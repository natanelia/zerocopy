import type { SharedMap } from './shared-browser';
import type { TaskContext, TaskSet } from '../worker-tasks';

export interface Model {
  readonly map: SharedMap<'number'>;
}

export interface ScanResult {
  readonly iterations: number;
  readonly cancelled: boolean;
}

export interface Tasks extends TaskSet<Model> {
  scan: (context: TaskContext<Model>, limit: number) => ScanResult;
  stats: (context: TaskContext<Model>) => ScanResult;
}
