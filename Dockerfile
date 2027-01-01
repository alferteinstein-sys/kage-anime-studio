FROM node:22-bookworm-slim

# System tools the engine needs at runtime:
# - ffmpeg for joining/muxing/exporting films
# - python3 + pip for the optional Piper neural voice path
# - espeak-ng native data (the app also ships the WASM build, but this keeps a native fallback available)
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      ffmpeg \
      python3 \
      python3-pip \
      espeak-ng \
      ca-certificates \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install Node dependencies first (cached layer). The repo has no lock file,
# so npm install is used instead of npm ci.
COPY package.json ./
RUN npm install --no-audit --no-fund

# Copy the rest of the project.
COPY . .

# Optional Piper model location (only used if PIPER_MODEL is set).
# The default path expected by the app:
RUN mkdir -p /app/.data/voices

# Build the production bundle.
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

# Pre-download the Kokoro model into the transformers cache so speech works
# without internet at request time.
RUN node scripts/warm-kokoro.mjs

# Make sure the runtime data folders exist in the image.
RUN mkdir -p /app/.data/jobs /app/.data/clips /app/.data/renders /app/.data/voices

ENV NODE_ENV=production
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
ENV FFMPEG_PATH=/usr/bin/ffmpeg
# Keep native memory low on the 512 MB free plan.
ENV MALLOC_ARENA_MAX=1
ENV MALLOC_TRIM_THRESHOLD_=131072
ENV NODE_OPTIONS="--max-old-space-size=256 --expose-gc"

EXPOSE 3000

CMD ["npm", "run", "start"]
