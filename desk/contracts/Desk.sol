// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

interface IERC20 {
    function approve(address spender, uint256 amount) external returns (bool);
    function balanceOf(address account) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
}

/// Circle's contract that checks a message and mints the dollars it carries.
interface ITransmitter {
    function receiveMessage(bytes calldata message, bytes calldata attestation) external returns (bool);
}

/// Circle's contract that burns dollars here to mint them elsewhere.
interface IMessenger {
    function depositForBurnWithHook(
        uint256 amount,
        uint32 destinationDomain,
        bytes32 mintRecipient,
        address burnToken,
        bytes32 destinationCaller,
        uint256 maxFee,
        uint32 minFinalityThreshold,
        bytes calldata hookData
    ) external;
}

/// The desk of one broker, for families whose pot is on Stellar.
///
/// Dollars arrive over Circle's CCTP together with an order that only the pot
/// can write: who the shares are for, which company, and the fewest shares to
/// accept. The desk fills exactly that order. If it can't, it sends the dollars
/// back to the pot in the same step, so they never wait here on anyone's word.
contract Desk {
    /// Shares are counted in millionths, as on Stellar.
    uint256 public constant SHARE_UNIT = 1_000_000;
    uint256 public constant MAX_PRICE_AGE = 7 days;

    uint32 private constant STELLAR = 27;
    uint32 private constant FINALIZED = 2_000;

    // Where things are in a CCTP message, counted in bytes.
    uint256 private constant SOURCE_DOMAIN = 4;
    uint256 private constant MESSAGE_SENDER = 148 + 100;
    uint256 private constant ORDER = 148 + 228;
    uint256 private constant ORDER_LENGTH = 192;

    struct Listing {
        /// Price of one whole share, in token units.
        uint256 price;
        /// Shares the broker says it holds for Seabe families.
        uint256 held;
        /// Shares this contract has promised to families.
        uint256 issued;
        uint256 updatedAt;
    }

    /// How one order ended. No shares means the dollars went back.
    struct Outcome {
        uint256 amount;
        uint256 shares;
    }

    IERC20 public immutable token;
    ITransmitter public immutable transmitter;
    IMessenger public immutable messenger;
    address public immutable broker;
    /// The Seabe contract on Stellar. Orders from anyone else are refused.
    bytes32 public immutable pot;
    /// Circle's contract on Stellar that delivers dollars to a pot's address.
    bytes32 public immutable forwarder;

    mapping(bytes32 ticker => Listing) public listings;
    bytes32[] private tickers;
    mapping(bytes32 member => mapping(bytes32 ticker => uint256)) private holdings;
    mapping(bytes32 member => bytes32[]) private owned;

    /// What happened to each payment, by its receipt.
    mapping(bytes32 receipt => Outcome) public outcomes;

    event HoldingsReported(bytes32 indexed ticker, uint256 price, uint256 held, uint256 issued);
    event Bought(bytes32 indexed receipt, bytes32 indexed ticker, string member, uint256 amount, uint256 shares);
    event SentBack(bytes32 indexed receipt, bytes32 indexed ticker, uint256 amount);

    error NotTheBroker();
    error InvalidAmount();
    error NotFromThePot();
    error NothingArrived();

    constructor(
        IERC20 token_,
        ITransmitter transmitter_,
        IMessenger messenger_,
        address broker_,
        bytes32 pot_,
        bytes32 forwarder_
    ) {
        token = token_;
        transmitter = transmitter_;
        messenger = messenger_;
        broker = broker_;
        pot = pot_;
        forwarder = forwarder_;
    }

    /// The broker reports a company's price and how many shares it holds.
    function reportHoldings(bytes32 ticker, uint256 price, uint256 held) external {
        if (msg.sender != broker) revert NotTheBroker();
        if (price == 0) revert InvalidAmount();
        Listing storage listing = listings[ticker];
        if (listing.price == 0) tickers.push(ticker);
        listing.price = price;
        listing.held = held;
        listing.updatedAt = block.timestamp;
        emit HoldingsReported(ticker, price, held, listing.issued);
    }

    /// Collects one transfer and fills its order. Anyone may deliver it: the
    /// message says what happens, and Circle accepts each message only once.
    function settle(bytes calldata message, bytes calldata attestation) external returns (uint256 shares) {
        if (message.length != ORDER + ORDER_LENGTH) revert NotFromThePot();
        if (uint32(bytes4(message[SOURCE_DOMAIN:])) != STELLAR) revert NotFromThePot();
        if (bytes32(message[MESSAGE_SENDER:]) != pot) revert NotFromThePot();

        uint256 before = token.balanceOf(address(this));
        transmitter.receiveMessage(message, attestation);
        uint256 amount = token.balanceOf(address(this)) - before;
        if (amount == 0) revert NothingArrived();

        bytes calldata order = message[ORDER:];
        bytes calldata member = order[:56];
        bytes32 ticker = bytes32(order[56:88]);
        uint256 minShares = uint128(bytes16(order[88:104]));
        bytes32 receipt = bytes32(order[104:136]);

        shares = _quote(ticker, amount);
        if (shares < minShares) shares = 0;
        outcomes[receipt] = Outcome(amount, shares);
        if (shares == 0) {
            _sendBack(amount, order[136:]);
            emit SentBack(receipt, ticker, amount);
            return 0;
        }
        _credit(keccak256(member), ticker, shares);
        require(token.transfer(broker, amount));
        emit Bought(receipt, ticker, string(member), amount, shares);
    }

    /// Every company a Stellar address owns shares in, and how many millionths.
    function portfolio(string calldata member) external view returns (bytes32[] memory which, uint256[] memory shares) {
        bytes32 owner = keccak256(bytes(member));
        which = owned[owner];
        shares = new uint256[](which.length);
        for (uint256 i; i < which.length; i++) {
            shares[i] = holdings[owner][which[i]];
        }
    }

    /// Every company the broker has reported on.
    function companies() external view returns (bytes32[] memory) {
        return tickers;
    }

    /// Whether the broker still holds every share promised to families.
    function isBacked(bytes32 ticker) external view returns (bool) {
        return listings[ticker].issued <= listings[ticker].held;
    }

    /// Shares that `amount` buys, or zero if the broker can't sell them now.
    function _quote(bytes32 ticker, uint256 amount) private view returns (uint256 shares) {
        Listing storage listing = listings[ticker];
        if (listing.price == 0 || block.timestamp - listing.updatedAt > MAX_PRICE_AGE) return 0;
        shares = (amount * SHARE_UNIT) / listing.price;
        if (listing.issued + shares > listing.held) return 0;
    }

    function _credit(bytes32 owner, bytes32 ticker, uint256 shares) private {
        listings[ticker].issued += shares;
        if (holdings[owner][ticker] == 0) owned[owner].push(ticker);
        holdings[owner][ticker] += shares;
    }

    function _sendBack(uint256 amount, bytes calldata depositAddress) private {
        token.approve(address(messenger), amount);
        // The layout Circle's forwarder expects: 24 empty bytes, a version, the
        // length of the address, and the address.
        bytes memory hook = abi.encodePacked(bytes24(0), uint32(0), uint32(depositAddress.length), depositAddress);
        messenger.depositForBurnWithHook(amount, STELLAR, forwarder, address(token), forwarder, 0, FINALIZED, hook);
    }
}
