using System.Net;
using System.Runtime.CompilerServices;

[assembly: InternalsVisibleTo("Etw.Tests")]

internal readonly record struct PacketKey(
    string Protocol, int Pid, IPAddress Source, int SourcePort, IPAddress Destination, int DestinationPort);

internal readonly record struct LocalFlow(
    string Protocol, int Pid, IPAddress Local, int LocalPort, IPAddress Remote, int RemotePort)
{
    // A receive callback can report the adapter on either side. Packet direction
    // affects the byte counter only and cannot be used to infer the local port.
    public static LocalFlow? Resolve(PacketKey pair, IReadOnlySet<IPAddress> addresses)
    {
        if (pair.SourcePort is < 0 or > 65535 || pair.DestinationPort is < 0 or > 65535)
            return null;

        var source = Canonical(pair.Source);
        var destination = Canonical(pair.Destination);
        bool IsAdapter(IPAddress ip) => addresses.Contains(ip) ||
            (ip.AddressFamily == System.Net.Sockets.AddressFamily.InterNetwork && addresses.Contains(ip.MapToIPv6()));

        // Preserve the source-first tie break for two local endpoints and
        // for adapters which expose an empty unicast address list.
        var fromSource = addresses.Count == 0 || IsAdapter(source);
        if (!fromSource && !IsAdapter(destination)) return null;
        var local = fromSource ? source : destination;
        if (IPAddress.IsLoopback(local)) return null;

        return new LocalFlow(pair.Protocol, Math.Max(0, pair.Pid), local,
            fromSource ? pair.SourcePort : pair.DestinationPort,
            fromSource ? destination : source, fromSource ? pair.DestinationPort : pair.SourcePort);
    }

    private static IPAddress Canonical(IPAddress ip) => ip.IsIPv4MappedToIPv6 ? ip.MapToIPv4() : ip;
}

internal static class EtwNormalizationSelfTest
{
    public static void Run()
    {
        foreach (var (local, peer) in new[] {
            ("192.0.2.1", "198.51.100.9"), ("2001:db8:1::1", "2001:db8:2::9")
        })
        {
            var host = IPAddress.Parse(local);
            var remote = IPAddress.Parse(peer);
            var addresses = new HashSet<IPAddress> { host };
            var expected = new LocalFlow("tcp", 42, host, 57342, remote, 80);
            var first = new PacketKey("tcp", 42, host, 57342, remote, 80);
            var last = new PacketKey("tcp", 42, remote, 80, host, 57342);
            if (LocalFlow.Resolve(first, addresses) != expected ||
                LocalFlow.Resolve(last, addresses) != expected ||
                LocalFlow.Resolve(first with { Source = remote }, addresses) is not null)
                throw new InvalidOperationException($"ETW normalization failed for {host.AddressFamily}.");
        }
        Console.WriteLine("ETW endpoint normalization self-test passed.");
    }
}
