using System.Diagnostics;

internal sealed class SamplingLoop(HelperConfig config, AdapterResolver resolver, Feed feed,
    ModeControl controls, string[] args, IHostApplicationLifetime lifetime) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        // Bind first. A port collision must never create a kernel session.
        var ready = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        using var registration = lifetime.ApplicationStarted.Register(() => ready.TrySetResult());
        await ready.Task.WaitAsync(stoppingToken);
        try
        {
            using var owner = await OwnerLink.ConnectAsync(args, controls.IsCollector, stoppingToken);
            if (owner != null) _ = owner.WatchAsync(lifetime);
            var sampler = new StandardSampler(resolver);
            using var timer = new PeriodicTimer(TimeSpan.FromMilliseconds(config.SampleIntervalMs));
            using var meter = controls.IsCollector ? new EtwMeter() : null;
            meter?.Start(stoppingToken);
            var clock = Stopwatch.StartNew();
            bool first = true;
            do
            {
                var frame = sampler.Read(controls.Snapshot);
                var seconds = first ? config.SampleIntervalMs / 1000d : Math.Max(0.001, clock.Elapsed.TotalSeconds);
                clock.Restart();
                first = false;
                if (meter != null) frame = meter.Enrich(frame, seconds);
                else frame = controls.Select(frame);
                frame = frame with { SampleIntervalMs = config.SampleIntervalMs };
                if (owner != null) await owner.SendAsync(frame, stoppingToken);
                feed.Publish(frame);
            } while (await timer.WaitForNextTickAsync(stoppingToken));
        }
        catch (Exception) when (stoppingToken.IsCancellationRequested) { }
        catch (Exception e)
        {
            Console.Error.WriteLine("Sampler stopped: " + e.Message);
            Environment.ExitCode = 1;
            lifetime.StopApplication();
        }
    }
}
