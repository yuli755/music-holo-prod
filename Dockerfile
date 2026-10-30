# ==========================================
# 阶段 1: 依赖安装阶段 (Deps)
# ==========================================
FROM node:22-alpine AS deps
RUN apk add --no-cache libc6-compat
WORKDIR /app

COPY package.json package-lock.json* pnpm-lock.yaml* yarn.lock* ./
RUN \
  if [ -f pnpm-lock.yaml ]; then corepack enable pnpm && pnpm i --frozen-lockfile --dangerously-allow-all-builds; \
  elif [ -f package-lock.json ]; then npm ci; \
  elif [ -f yarn.lock ]; then yarn --frozen-lockfile; \
  else npm i; \
  fi

# ==========================================
# 阶段 2: 项目编译构建阶段 (Builder)
# ==========================================
FROM node:22-alpine AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Next.js 构建入口仍按标准根目录解析；源码真实归档在 shared-web-app/。
RUN rm -rf ./src ./public && cp -a shared-web-app/src ./src && cp -a shared-web-app/public ./public

# 生产环境编译，关闭 Next.js 遥测
ENV NEXT_TELEMETRY_DISABLED=1
ENV NODE_ENV=production
ENV DATABASE_URL="postgresql://postgres:postgres123@localhost:5432/music_holo"

RUN npm run build

# ==========================================
# 阶段 3: 极致精简生产运行镜像 (Runner)
# ==========================================
FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME="0.0.0.0"

# 创建非 root 安全运行用户
RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 nextjs

# 拷贝静态资源与构建产物
COPY --from=builder /app/shared-web-app/public ./public
COPY --from=builder /app/shared-web-app/src ./shared-web-app/src

# 当配置了 output: "standalone" 时支持独立包；未开启时拷贝完整生产产物与 node_modules
COPY --from=builder --chown=nextjs:nodejs /app/.next ./.next
COPY --from=builder --chown=nextjs:nodejs /app/node_modules ./node_modules
COPY --from=builder --chown=nextjs:nodejs /app/package.json ./package.json

# 【关键】next start 会在工作目录重新读取 next.config.ts。
# 若镜像里没有这个文件，images.localPatterns 会回退成 Next 默认值
# （只放行不带查询串的本地路径），于是封面 /api/img?u=... 会被图片
# 优化器统一拒绝为 400，表现为「歌曲封面全部不显示」。
COPY --from=builder --chown=nextjs:nodejs /app/next.config.ts ./next.config.ts

# 预建 Next 缓存目录并交给运行用户：挂载持久卷时可继承正确属主，
# 让「图片优化结果 + fetch 缓存」跨容器重建存活，显著提升二次加载速度
RUN mkdir -p /app/.next/cache && chown -R nextjs:nodejs /app/.next

USER nextjs

EXPOSE 3000

CMD ["npm", "run", "start"]
