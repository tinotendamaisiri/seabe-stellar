// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

/// Stands in for USDC and for both of Circle's contracts in the tests.
contract FakeCircle {
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    mapping(bytes32 => bool) private used;

    uint256 public returned;
    bytes32 public returnedTo;
    bytes public returnedHook;

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        return true;
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        balanceOf[msg.sender] -= amount;
        balanceOf[to] += amount;
        return true;
    }

    /// Circle's signature is the word "signed" here.
    function receiveMessage(bytes calldata message, bytes calldata attestation) external returns (bool) {
        require(keccak256(attestation) == keccak256("signed"), "bad signature");
        require(!used[keccak256(message)], "already received");
        require(bytes32(message[108:]) == bytes32(uint256(uint160(msg.sender))), "wrong caller");
        used[keccak256(message)] = true;
        address recipient = address(uint160(uint256(bytes32(message[148 + 36:]))));
        balanceOf[recipient] += uint256(bytes32(message[148 + 68:]));
        return true;
    }

    function depositForBurnWithHook(
        uint256 amount,
        uint32 destinationDomain,
        bytes32 mintRecipient,
        address burnToken,
        bytes32 destinationCaller,
        uint256 maxFee,
        uint32 minFinalityThreshold,
        bytes calldata hookData
    ) external {
        require(destinationDomain == 27 && burnToken == address(this), "wrong route");
        require(mintRecipient == destinationCaller && maxFee == 0 && minFinalityThreshold == 2000, "money lost");
        allowance[msg.sender][address(this)] -= amount;
        balanceOf[msg.sender] -= amount;
        returned = amount;
        returnedTo = mintRecipient;
        returnedHook = hookData;
    }
}
