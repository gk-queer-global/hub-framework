import { ColdStartMeasurement } from './measurements/cold-start.ts';
import { FunctionalParityMeasurement } from './measurements/functional-parity.ts';
import { LatencyThroughputMeasurement } from './measurements/latency-throughput.ts';
import { MaintenanceSurfaceMeasurement } from './measurements/maintenance-surface.ts';
import { MeasurementRegistry } from './measurements/measurement-registry.ts';
import { PageRouteMeasurement } from './measurements/page-route.ts';
import { ResourceUseMeasurement } from './measurements/resource-use.ts';
import { SecurityScanMeasurement } from './measurements/security-scan.ts';
import { SetupTimeMeasurement } from './measurements/setup-time.ts';
import { SizeMeasurement } from './measurements/size.ts';
import { TestSuitesMeasurement } from './measurements/test-suites.ts';

/** Every built-in measurement, in run order within each phase. */
export function defaultRegistry(): MeasurementRegistry {
  return new MeasurementRegistry()
    .register(new SizeMeasurement())
    .register(new MaintenanceSurfaceMeasurement())
    .register(new SecurityScanMeasurement())
    .register(new ColdStartMeasurement())
    .register(new FunctionalParityMeasurement())
    .register(new ResourceUseMeasurement())
    .register(new PageRouteMeasurement())
    .register(new LatencyThroughputMeasurement())
    .register(new TestSuitesMeasurement())
    .register(new SetupTimeMeasurement());
}

/** Metric keys repeated in the report's headline table. */
export const HEADLINES: Readonly<Record<string, readonly string[]>> = {
  'functional-parity': ['passed'],
  'latency-throughput': [
    'list.fixed-rate.p99', 'list.max-throughput.rps', 'search.max-throughput.rps', 'get.max-throughput.rps', 'write.fixed-rate.p99', 'write.max-throughput.rps',
  ],
  'cold-start': ['median', 'p90'],
  'resource-use': ['total.steady', 'total.peak'],
  size: [],
  'maintenance-surface': ['loc.source', 'loc.tests', 'deps.direct.sum', 'deps.total.sum', 'production.parts', 'languages.count'],
  'setup-time': ['total'],
};

/** Caveats that hold for any run on one machine. */
export const GENERAL_CAVEATS: readonly string[] = [
  'Single machine: the load generator and the server share the same vCPUs, so absolute throughput is lower than on separate hosts; both stacks pay the same cost.',
  'Local runs only: nothing was deployed. Network latency to users, TLS, CDN caching and production autoscaling are not in these numbers.',
  'Each stack ran alone (one server at a time) with the same fixture, settings and order of runs.',
];
