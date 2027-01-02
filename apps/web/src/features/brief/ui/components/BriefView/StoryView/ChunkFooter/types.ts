export interface ChunkStep {
  chunkId: string;
  crossesGroup: boolean;
}

export interface ChunkSteps {
  previous?: ChunkStep;
  next?: ChunkStep;
}
