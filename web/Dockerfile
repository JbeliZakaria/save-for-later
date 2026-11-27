# The website version, ready for any host that runs containers.
#
#   docker build -f web/Dockerfile -t save-for-later .
#   docker run -p 8080:8080 save-for-later
#
# yt-dlp and ffmpeg are installed here because the browser cannot run them.
FROM node:22-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 ca-certificates curl ffmpeg \
  && curl -fsSL -o /usr/local/bin/yt-dlp https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp \
  && chmod +x /usr/local/bin/yt-dlp \
  && apt-get purge -y curl \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY web ./web
COPY src ./src
COPY renderer ./renderer
COPY assets ./assets

ENV HOST=0.0.0.0 \
    PORT=8080 \
    LATER_YTDLP=/usr/local/bin/yt-dlp

EXPOSE 8080

CMD ["node", "web/server.js"]
