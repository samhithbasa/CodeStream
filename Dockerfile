# First the pages: React, built into plain files
FROM node:22-bullseye-slim AS pages
WORKDIR /app/client
COPY client/package*.json ./
RUN npm ci
COPY client ./
COPY shared ../shared
RUN npm run build

# Use a Node.js base image
FROM node:22-bookworm

# Install compilers and dependencies
RUN apt-get update && apt-get install -y \
    build-essential \
    python3 \
    python3-pip \
    default-jdk \
    && rm -rf /var/lib/apt/lists/*

# Set working directory
WORKDIR /app

# Copy package files
COPY package*.json ./

# Install dependencies
RUN npm ci --omit=dev

# Copy the rest of the application
COPY . .
COPY --from=pages /app/client/dist ./client/dist

# The packages published apps use most
RUN node scripts/prepare-runtime.js

# Create temp directories and ensure they are writable
RUN mkdir -p /tmp/compilex_temp saved_codes shared_codes frontend_projects frontend_assets \
    && chmod -R 777 /tmp/compilex_temp saved_codes shared_codes frontend_projects frontend_assets

# Expose the port
EXPOSE 3000

# Set environment variables
ENV NODE_ENV=production
ENV PORT=3000

# Use /tmp for compiler temp files as it's writable in Render
ENV COMPILEX_TEMP=/tmp/compilex_temp

# Start the application
CMD ["node", "Api.js"]
