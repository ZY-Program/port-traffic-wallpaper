using System.Net.NetworkInformation;
using static Assert;

internal static class AdapterTests
{
    private sealed class Clock : TimeProvider
    {
        public long Tick { get; set; }
        public override long TimestampFrequency => 1000;
        public override long GetTimestamp() => Tick;
    }

    public static void Run()
    {
        static AdapterInfo Nic(string name, bool gateway, bool primary) =>
            new(name + "-id", name, "LAN " + name, "Ethernet", "Up", 100, gateway, true, primary);
        var routed = Nic("one", false, true);
        var gateway = Nic("two", true, false);
        var fast = Nic("three", false, false) with { LinkSpeedMbps = 1000 };
        var vpn = Nic("vpn", false, true) with { IsPreferred = false };
        var down = gateway with { IsPreferred = false, Status = "Down" };
        Check(AdapterPolicy.Select([gateway, routed], null) == routed, "route before gateway");
        Check(AdapterPolicy.Select([fast, gateway], null)?.Name == "two", "gateway before speed");
        Check(AdapterPolicy.Select([vpn, fast], null)?.Name == "three", "prefer physical over vpn");
        Check(AdapterPolicy.Select([vpn], "missing")?.Name == "vpn", "online fallback");
        Check(AdapterPolicy.Select([down], null) == null, "offline");
        foreach (var pinned in new[] { "TWO-id", "two", "LAN TWO" })
            Check(AdapterPolicy.Select([routed, down], pinned) == down, "pin " + pinned);
        Check(!AdapterPolicy.Preferred(NetworkInterfaceType.Ethernet, "alias", "Hyper-V"), "virtual");

        var time = new Clock();
        var rates = new RateWindow(time);
        Check(rates.Update("a", 1000, 20) == (0, 0, 0), "first observation");
        time.Tick = 250;
        Check(rates.Update("a", 1100, 70) == (400, 200, .25), "bytes per second");
        time.Tick = 750;
        Check(rates.Update("a", 3, 71) == (0, 2, .5), "counter reset");
        time.Tick = 1000;
        Check(rates.Update("b", 9000, 700) == (0, 0, 0), "adapter changed");
        rates.Reset();
        time.Tick = 1100;
        Check(rates.Update("b", 9100, 740) == (0, 0, 0), "offline then recovered");
        Check(rates.Update("b", 9200, 750) == (0, 0, 0), "repeated timestamp");
    }
}
