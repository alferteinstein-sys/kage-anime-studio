import sharp from "sharp";

// The free server has 512 MB. sharp's own caches and worker pool hold decoded
// images long after a step ends, so keep both small: one thread, no cache.
sharp.cache(false);
sharp.concurrency(1);

export {};
