// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.30;

interface IERC20Lane {
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
}

interface ILayerZeroEndpoint {
    struct MessagingParams {
        uint32 dstEid;
        bytes32 receiver;
        bytes message;
        bytes options;
        bool payInLzToken;
    }

    struct MessagingFee {
        uint256 nativeFee;
        uint256 lzTokenFee;
    }

    struct MessagingReceipt {
        bytes32 guid;
        uint64 nonce;
        MessagingFee fee;
    }

    function quote(MessagingParams calldata params, address sender) external view returns (MessagingFee memory);
    function send(MessagingParams calldata params, address refund) external payable returns (MessagingReceipt memory);
}

interface IAxelarGateway {
    function callContract(string calldata chain, string calldata destination, bytes calldata payload) external;
}

interface IAxelarGasService {
    function payNativeGasForContractCall(
        address sender,
        string calldata chain,
        string calldata destination,
        bytes calldata payload,
        address refund
    ) external payable;
}

/// A way to Stellar other than Circle's. SeabeRoute holds a worker's rules and
/// calls it the way it calls Circle's messenger, so the same rules hold on
/// every way. A lane locks the dollars here and sends word to Seabe's dock on
/// Stellar, which pays out the same dollars there.
abstract contract Lane {
    error OnlyRoute();
    error RouteIsSet();
    error OnlyOpener();

    IERC20Lane public immutable dollar;
    address private immutable opener;
    /// The only contract that can send anything through here.
    address public route;

    constructor(IERC20Lane dollar_) {
        dollar = dollar_;
        opener = msg.sender;
    }

    /// Pays what LayerZero or Axelar ask for carrying the messages.
    receive() external payable {}

    /// The route needs the lane's address first, so it is named afterwards, once.
    function open(address route_) external {
        if (msg.sender != opener || route != address(0)) revert RouteIsSet();
        route = route_;
    }

    /// Has the shape of Circle's function. Only the amount and the account in the hook matter here.
    function depositForBurnWithHook(
        uint256 amount,
        uint32,
        bytes32,
        address,
        bytes32,
        uint256,
        uint32,
        bytes calldata hook
    ) external {
        if (msg.sender != route) revert OnlyRoute();
        require(dollar.transferFrom(msg.sender, address(this), amount));
        // The hook starts with 32 bytes for Circle, and then comes the account as text.
        carry(abi.encodePacked(uint64(amount), hook[32:]));
    }

    /// The dock has paid out what is locked here, so Seabe takes it to fill the dock again.
    function collect(address to, uint256 amount) external {
        if (msg.sender != opener) revert OnlyOpener();
        require(dollar.transfer(to, amount));
    }

    /// What the message costs right now, in the chain's own coin. The lane pays it, not the worker.
    function fee(bytes memory message) public view virtual returns (uint256);

    function carry(bytes memory message) internal virtual;
}

contract LayerZeroLane is Lane {
    /// Stellar's test network, in LayerZero's numbering.
    uint32 private constant STELLAR = 40600;
    /// Asks LayerZero's executor to deliver the message, with this much gas.
    bytes private constant OPTIONS = abi.encodePacked(uint16(3), uint8(1), uint16(17), uint8(1), uint128(1_000_000));

    ILayerZeroEndpoint public immutable endpoint;
    bytes32 public immutable dock;

    constructor(IERC20Lane dollar_, ILayerZeroEndpoint endpoint_, bytes32 dock_) Lane(dollar_) {
        endpoint = endpoint_;
        dock = dock_;
    }

    function fee(bytes memory message) public view override returns (uint256) {
        return endpoint.quote(paramsFor(message), address(this)).nativeFee;
    }

    function carry(bytes memory message) internal override {
        endpoint.send{value: fee(message)}(paramsFor(message), address(this));
    }

    function paramsFor(bytes memory message) private view returns (ILayerZeroEndpoint.MessagingParams memory) {
        return ILayerZeroEndpoint.MessagingParams(STELLAR, dock, message, OPTIONS, false);
    }
}

contract AxelarLane is Lane {
    /// What Axelar gets for each message. It returns what it doesn't need.
    uint256 private constant FEE = 0.0005 ether;

    IAxelarGateway public immutable gateway;
    IAxelarGasService public immutable gasService;
    string public chain;
    string public dock;

    constructor(
        IERC20Lane dollar_,
        IAxelarGateway gateway_,
        IAxelarGasService gasService_,
        string memory chain_,
        string memory dock_
    ) Lane(dollar_) {
        gateway = gateway_;
        gasService = gasService_;
        chain = chain_;
        dock = dock_;
    }

    function fee(bytes memory) public pure override returns (uint256) {
        return FEE;
    }

    function carry(bytes memory message) internal override {
        gasService.payNativeGasForContractCall{value: FEE}(address(this), chain, dock, message, address(this));
        gateway.callContract(chain, dock, message);
    }
}
