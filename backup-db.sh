#!/bin/bash
# ==============================================================
# 生产环境 PostgreSQL 数据库一键自动备份与清理脚本
# 建议配置 Linux Crontab 定时执行，例如每天凌晨 3:00 备份：
# 0 3 * * * /bin/bash /your/project/path/backup-db.sh >> /var/log/db-backup.log 2>&1
# ==============================================================

set -e

# 配置区域
BACKUP_DIR="/data/backups/music_holo"
CONTAINER_NAME="music-aggregator-db"
DB_USER="postgres"
DB_NAME="music_holo"
TIMESTAMP=$(date +"%Y%m%d_%H%M%S")
BACKUP_FILE="${BACKUP_DIR}/backup_${DB_NAME}_${TIMESTAMP}.sql.gz"
KEEP_DAYS=7 # 保留最近 7 天的备份

# 1. 创建备份目录
mkdir -p "${BACKUP_DIR}"

echo "[$(date)] 开始备份数据库: ${DB_NAME}..."

# 2. 从 Docker 容器中热备份并直接压缩存储
docker exec -t "${CONTAINER_NAME}" pg_dump -U "${DB_USER}" "${DB_NAME}" | gzip > "${BACKUP_FILE}"

if [ -f "${BACKUP_FILE}" ]; then
  FILESIZE=$(du -h "${BACKUP_FILE}" | cut -f1)
  echo "[$(date)] 备份成功! 文件: ${BACKUP_FILE} (大小: ${FILESIZE})"
else
  echo "[$(date)] 备份失败!" >&2
  exit 1
fi

# 3. 自动清理超过 7 天的历史陈旧备份
find "${BACKUP_DIR}" -type f -name "backup_${DB_NAME}_*.sql.gz" -mtime +${KEEP_DAYS} -exec rm -f {} \;
echo "[$(date)] 已清理超过 ${KEEP_DAYS} 天的旧备份文件。"
