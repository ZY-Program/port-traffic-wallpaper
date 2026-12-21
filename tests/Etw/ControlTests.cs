using System.IO.Pipes;
using Microsoft.Extensions.Hosting;

internal static class ControlTests
{
    private static void Require(bool valid, string name)
    {
        if (!valid) throw new Exception(name);
    }

    private static async Task Until(Func<bool> done)
    {
        using var stop = new CancellationTokenSource(5000);
        while (!done()) await Task.Delay(10, stop.Token);
    }

    public static async Task Run()
    {
        var config = new HelperConfig();
        var mode = new HelperRunMode(false, config.Port);
        var standard = MetricsPayload.Offline(123, "fixture");
        var enhanced = standard with { DataSource = "etw" };
        var stop = new TaskCompletionSource();
        var attempts = 0;
        Action<MetricsPayload>? deliver = null;
        using var control = new ModeControl(config, mode, async (send, token) =>
        {
            Interlocked.Increment(ref attempts);
            deliver = send;
            if (attempts == 1) await stop.Task.WaitAsync(token);
            else throw new IOException("fixture cancellation");
        });
        Require(control.Start().Status == "starting", "first start");
        control.Start();
        await Until(() => deliver != null);
        var old = deliver!;
        old(standard);
        Require(!control.Status.Live && attempts == 1, "reject standard frames and repeated launch");
        old(enhanced);
        Require(control.Select(standard).Enhanced.Status == "live", "live from first actual ETW frame");
        control.Stop();
        control.Stop();
        old(enhanced);
        Require(control.Select(standard).DataSource == "standard" && !control.Snapshot.Requested, "late frame");
        control.Start();
        await Until(() => control.Status.Status == "failed");
        Require(!control.Snapshot.Requested && control.Status.Error == "fixture cancellation", "failure");
        control.Dispose();
        control.Start();
        Require(attempts == 2, "disposed launch");

        using var conflict = new ModeControl(config with {EnhancedPort = config.Port}, mode);
        Require(conflict.Start().Status == "failed", "port conflict before elevation");
        using var worker = new ModeControl(config, mode with {IsCollector = true});
        Require(worker.Start().Status == "unavailable", "never chain launches");

        using var cts = new CancellationTokenSource(5000);
        var never = Task.Delay(Timeout.Infinite, cts.Token);
        try
        {
            await CollectorProcess.WaitForOwnerAsync(never, never, TimeSpan.FromMilliseconds(50), cts.Token);
            throw new Exception("unbounded handshake");
        }
        catch (TimeoutException) { }
        try
        {
            await CollectorProcess.WaitForOwnerAsync(never, Task.CompletedTask, TimeSpan.FromSeconds(1), cts.Token);
            throw new Exception("ignored early exit");
        }
        catch (IOException) { }
        var id = Guid.NewGuid().ToString("N");
        using var server = CollectorProcess.CreatePipe(id);
        var waiting = server.WaitForConnectionAsync(cts.Token);
        using var link = (await OwnerLink.ConnectAsync(["--owner-pipe", id], true, cts.Token))!;
        await CollectorProcess.WaitForOwnerAsync(waiting, never, TimeSpan.FromSeconds(1), cts.Token);
        using var lifetime = new TestLifetime();
        var watch = link.WatchAsync(lifetime);
        var sending = link.SendAsync(enhanced, cts.Token);
        int frames = 0;
        try
        {
            await CollectorProcess.ReadFramesAsync(server, f => {
                Require(f.TimestampMs == 123 && f.DataSource == "etw", "pipe round trip");
                frames++;
            }, 120, cts.Token);
            throw new Exception("stale stream not detected");
        }
        catch (OperationCanceledException) when (!cts.IsCancellationRequested) { }
        await sending;
        Require(frames == 1, "pipe framing");
        server.Dispose();
        await watch.WaitAsync(cts.Token);
        Require(lifetime.ApplicationStopping.IsCancellationRequested, "owner crash cancels collector");
        Console.WriteLine("Mode retries, late frames, real pipe timeout and owner interruption passed.");
    }

    private sealed class TestLifetime : IHostApplicationLifetime, IDisposable
    {
        private readonly CancellationTokenSource source = new();
        public CancellationToken ApplicationStarted => default;
        public CancellationToken ApplicationStopped => default;
        public CancellationToken ApplicationStopping => source.Token;
        public void StopApplication() => source.Cancel();
        public void Dispose() => source.Dispose();
    }
}
