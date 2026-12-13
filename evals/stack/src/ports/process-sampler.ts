export interface ProcessSnapshot {
  readonly pid: number;
  readonly parentPid: number;
  readonly comm: string;
  readonly rssBytes: number;
  /** User plus system CPU time used so far, in seconds. */
  readonly cpuSeconds: number;
}

/** Reads the processes of a tree (a root pid and all its descendants). */
export interface ProcessSampler {
  tree(rootPid: number): Promise<ProcessSnapshot[]>;
}
