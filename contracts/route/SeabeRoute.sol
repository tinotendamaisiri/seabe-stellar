// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.30;

interface IERC20 {
    function approve(address spender, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
}

interface ITokenMessenger {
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

/// Moves a worker's dollars to their own account on Stellar, inside the rules
/// that the worker signed. Their agent decides when, how much, and over which
/// way. It can't change the rules, go over them, or send the money anywhere
/// else. All ways count towards one daily limit.
contract SeabeRoute {
    struct Rules {
        /// The one key that can agree to a move for this worker.
        address agent;
        /// Most dollars it can move in one day, in millionths. Zero stops it.
        uint64 dailyMax;
        /// The day the agent last moved something, and how much that day.
        uint32 day;
        uint64 moved;
        /// How often the rules were set, so that old ones can't be set again.
        uint32 version;
        /// The worker's account on Stellar, such as "GABC…".
        string account;
    }

    /// More than the worker's rules allow today.
    error OverLimit(uint256 asked, uint256 left);
    /// The worker has set no rules, so nothing moves.
    error NoRules();
    /// Not signed by the worker, or by their agent.
    error WrongSignature();
    /// This decision has already moved this worker's money.
    error AlreadyMoved();
    /// There is no way with this number.
    error NoSuchWay(uint8 way);

    event RulesSet(address indexed worker, address indexed agent, uint256 dailyMax, string account);
    event Moved(address indexed worker, bytes32 indexed decision, uint256 amount, uint8 way, string account);

    bytes32 private constant RULES =
        keccak256("Rules(address worker,address agent,uint64 dailyMax,string account,uint32 version)");
    bytes32 private constant MOVE = keccak256("Move(address worker,uint256 amount,bytes32 decision,uint8 way)");
    /// Stellar, in Circle's numbering of chains.
    uint32 private constant STELLAR = 27;
    /// Asks Circle to vouch for a move within seconds, for a fee of about 0.01%.
    uint32 private constant FAST = 1000;

    IERC20 public immutable dollar;
    /// Circle's contract on Stellar that passes the dollars on to the account.
    bytes32 public immutable forwarder;
    bytes32 public immutable domain;

    /// Who carries the dollars: Circle first, and then our lanes, which have the shape of Circle's messenger.
    /// They are set once, when this contract is made.
    ITokenMessenger[] public ways;
    mapping(address worker => Rules) private rules;
    mapping(address worker => mapping(bytes32 decision => bool)) public hasMoved;

    constructor(IERC20 dollar_, ITokenMessenger[] memory ways_, bytes32 forwarder_) {
        dollar = dollar_;
        ways = ways_;
        forwarder = forwarder_;
        domain = keccak256(
            abi.encode(
                keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                keccak256("Seabe"),
                keccak256("1"),
                block.chainid,
                address(this)
            )
        );
        for (uint256 i; i < ways_.length; i++) dollar_.approve(address(ways_[i]), type(uint256).max);
    }

    function rulesOf(address worker) external view returns (Rules memory) {
        return rules[worker];
    }

    /// Anyone can hand in the rules, but only the worker can have signed them.
    function setRules(address worker, address agent, uint64 dailyMax, string calldata account, bytes calldata signature)
        external
    {
        Rules storage mine = rules[worker];
        uint32 version = mine.version + 1;
        bytes32 content = keccak256(abi.encode(RULES, worker, agent, dailyMax, keccak256(bytes(account)), version));
        if (signer(content, signature) != worker) revert WrongSignature();
        mine.agent = agent;
        mine.dailyMax = dailyMax;
        mine.version = version;
        mine.account = account;
        emit RulesSet(worker, agent, dailyMax, account);
    }

    /// Moves money for one decision of the agents, once. The agent signs it.
    function move(address worker, uint256 amount, bytes32 decision, uint8 way, bytes calldata signature) external {
        Rules storage mine = rules[worker];
        if (mine.agent == address(0)) revert NoRules();
        if (signer(keccak256(abi.encode(MOVE, worker, amount, decision, way)), signature) != mine.agent) {
            revert WrongSignature();
        }
        if (hasMoved[worker][decision]) revert AlreadyMoved();
        if (way >= ways.length) revert NoSuchWay(way);

        uint32 today = uint32(block.timestamp / 1 days);
        uint256 moved = mine.day == today ? mine.moved : 0;
        uint256 left = mine.dailyMax > moved ? mine.dailyMax - moved : 0;
        if (amount > left) revert OverLimit(amount, left);
        mine.day = today;
        mine.moved = uint64(moved + amount);
        hasMoved[worker][decision] = true;

        require(dollar.transferFrom(worker, address(this), amount));
        carry(ways[way], amount, mine.account);
        emit Moved(worker, decision, amount, way, mine.account);
    }

    function carry(ITokenMessenger way, uint256 amount, string memory account) private {
        way.depositForBurnWithHook(
            amount, STELLAR, forwarder, address(dollar), forwarder, amount / 1000 + 1, FAST, hook(account)
        );
    }

    /// Tells Circle's contract on Stellar whose account the dollars are for.
    function hook(string memory account) private pure returns (bytes memory) {
        return abi.encodePacked(bytes24(0), uint32(0), uint32(bytes(account).length), account);
    }

    function signer(bytes32 content, bytes calldata signature) private view returns (address found) {
        if (signature.length != 65) revert WrongSignature();
        found = ecrecover(
            keccak256(abi.encodePacked("\x19\x01", domain, content)),
            uint8(signature[64]),
            bytes32(signature[:32]),
            bytes32(signature[32:64])
        );
        if (found == address(0)) revert WrongSignature();
    }
}
