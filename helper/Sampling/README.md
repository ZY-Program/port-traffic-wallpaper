# Sampling

Every call to `StandardSampler.Read` observes one adapter. A sampler owns one rate window
and runs on a single sampling loop. UTC is used for frame timestamps, elapsed time comes
from a monotonic clock. A new adapter or a return from offline starts at zero. Counter
resets never produce a negative rate.

A configured ID, name or description wins even when the adapter is down. Automatic
selection prefers an active physical Ethernet or Wi-Fi interface on the best IPv4 route,
then one with a default gateway, then link speed. If none qualifies, use another online
interface excluding loopback and tunnels. Windows route queries read the local table.

`dotnet run --project tests/Sampling` uses synthetic counters and interfaces.

Only the selected adapter's local TCP connections in Established, SynSent, SynReceived or
CloseWait count. Include UDP wildcard bindings. Skip loopback. When no unicast addresses
are available, preserve the legacy fallback to all non-loopback endpoints. Partial table
errors do not discard the other protocol. Rows are sorted by local port, with no invented
per-port traffic in standard mode. Tests include wildcard, cross-adapter and boundary rows.
