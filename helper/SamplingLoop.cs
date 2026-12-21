using System.Diagnostics;

internal sealed class SamplingLoop(HelperConfig config, AdapterResolver resolver, Feed feed,
    ModeControl controls, IHostApplicationLifetime lifetime) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        // Bind first. A port collision must never create a kernel session.
        var ready = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        using var registration = lifetime.ApplicationStarted.Register(() => ready.TrySetResult());
        await ready.Task.WaitAsync(stoppingToken);
        try
        {
            var sampler = new StandardSampler(resolver);
            using var timer = new PeriodicTimer(TimeSpan.FromMilliseconds(config.SampleIntervalMs));
            using var meter = controls.IsCollector ? new EtwMeter() : null;
            meter?.Start(stoppingToken);
            var clock = Stopwatch.StartNew();
            do
            {
                var frame = sampler.Read(controls.Snapshot);
                var seconds = Math.Max(0.001, clock.Elapsed.TotalSeconds);
                clock.Restart();
                if (meter != null) frame = meter.Enrich(frame, seconds);
                feed.Publish(frame with { SampleIntervalMs = config.SampleIntervalMs });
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
