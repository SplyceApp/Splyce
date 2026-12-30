// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// Splyce lock: holds one leg of a swap ring in the chain's native coin.
/// The coins can only go two ways: to `to` with the secret before the deadline,
/// or back to `from` after it. Nobody, including the deployer, can redirect them.
contract SplyceLock {
    struct Lock {
        address from;
        uint64 deadline;
        uint8 state; // 0 none, 1 locked, 2 claimed, 3 refunded
        address to;
        uint128 amount;
        bytes32 hash;
    }

    uint256 public constant FEE_DIVISOR = 1000; // 0.1%, taken only when a leg is claimed
    uint256 public constant MAX_TIME = 2 days;
    address public feeTo;
    uint256 public fees;
    mapping(bytes32 => Lock) public locks;

    event Locked(bytes32 indexed id, bytes32 indexed ring, bytes32 indexed hash, address from, address to, uint256 amount, uint256 deadline);
    event Claimed(bytes32 indexed id, bytes32 secret);
    event Refunded(bytes32 indexed id);

    constructor() { feeTo = msg.sender; }

    function lock(bytes32 ring, bytes32 hash, address to, uint64 deadline) external payable returns (bytes32 id) {
        require(msg.value > 0 && msg.value <= type(uint128).max, "amount");
        require(to != address(0), "to");
        require(deadline > block.timestamp && deadline <= block.timestamp + MAX_TIME, "deadline");
        id = keccak256(abi.encode(ring, hash, msg.sender, to, msg.value, deadline));
        require(locks[id].state == 0, "exists");
        locks[id] = Lock(msg.sender, deadline, 1, to, uint128(msg.value), hash);
        emit Locked(id, ring, hash, msg.sender, to, msg.value, deadline);
    }

    /// Anyone may submit the secret; the coins always go to `to`.
    function claim(bytes32 id, bytes32 secret) external {
        Lock storage l = locks[id];
        require(l.state == 1, "state");
        require(block.timestamp < l.deadline, "late");
        require(sha256(abi.encodePacked(secret)) == l.hash, "secret");
        l.state = 2;
        uint256 fee = l.amount / FEE_DIVISOR;
        fees += fee;
        emit Claimed(id, secret);
        _send(l.to, l.amount - fee);
    }

    /// Anyone may trigger it after the deadline; the coins always return to `from`.
    function refund(bytes32 id) external {
        Lock storage l = locks[id];
        require(l.state == 1, "state");
        require(block.timestamp >= l.deadline, "early");
        l.state = 3;
        emit Refunded(id);
        _send(l.from, l.amount);
    }

    function collect() external {
        uint256 f = fees;
        fees = 0;
        _send(feeTo, f);
    }

    function _send(address a, uint256 v) private {
        (bool ok, ) = a.call{value: v}("");
        require(ok, "send");
    }
}
