declare module "espeak-ng" {
  interface ESpeakFs {
    readFile(name: string, options?: { encoding?: string }): Uint8Array;
  }
  interface ESpeakInstance {
    FS: ESpeakFs;
  }
  interface ESpeakOptions {
    arguments: string[];
  }
  const ESpeakNg: (options: ESpeakOptions) => Promise<ESpeakInstance>;
  export default ESpeakNg;
}
