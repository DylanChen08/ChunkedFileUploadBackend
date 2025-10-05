# 大文件分片上传后端服务

基于NestJS + TypeScript实现的大文件分片上传后端服务，支持断点续传、分片去重、流式下载等功能。

## 功能特性

- ✅ **分片上传**: 支持大文件分片上传，避免网络中断导致重新上传
- ✅ **断点续传**: 支持上传中断后从断点继续上传
- ✅ **分片去重**: 相同分片只存储一次，节省存储空间
- ✅ **Hash校验**: 支持分片和文件级别的MD5校验
- ✅ **并发控制**: 使用任务队列控制并发上传
- ✅ **流式下载**: 支持大文件流式下载，不占用大量内存
- ✅ **CORS支持**: 支持跨域请求

## 技术栈

- **NestJS**: Node.js企业级框架
- **TypeScript**: 类型安全的JavaScript
- **Multer**: 文件上传中间件
- **Stream**: Node.js流处理
- **Crypto**: 加密和哈希计算
- **fs-extra**: 文件系统操作

## 快速开始

### 1. 安装依赖

```bash
npm install
```

### 2. 启动服务

```bash
# 开发模式
npm run start:dev

# 生产模式
npm run build
npm run start:prod
```

### 3. 服务地址

服务启动后访问: `http://localhost:3000`

## API接口

### 1. 创建文件上传会话

```http
HEAD /upload/create
Headers:
  file-name: example.mp4
  file-size: 104857600
  chunk-size: 5242880

Response Headers:
  Upload-Token: uuid-token
  Chunk-Size: 5242880
```

### 2. Hash校验

```http
POST /upload/hash-check
Content-Type: application/json

{
  "uploadToken": "uuid-token",
  "hash": "chunk-hash-or-file-hash",
  "type": "chunk" // 或 "file"
}

Response:
{
  "hasFile": true,
  "rest": [1, 2, 3], // 仅文件hash校验时
  "url": "/upload/download/file-id" // 仅文件hash校验时
}
```

### 3. 分片上传

```http
POST /upload/chunk
Content-Type: multipart/form-data

FormData:
  uploadToken: uuid-token
  chunkIndex: 0
  chunkHash: chunk-hash
  chunk: [binary-data]

Response:
{
  "success": true,
  "message": "分片上传成功",
  "chunkHash": "chunk-hash"
}
```

### 4. 文件合并

```http
POST /upload/merge
Content-Type: application/json

{
  "uploadToken": "uuid-token",
  "fileHash": "file-hash",
  "fileName": "example.mp4",
  "fileSize": 104857600
}

Response:
{
  "success": true,
  "message": "文件合并成功",
  "fileId": "file-id",
  "url": "/upload/download/file-id"
}
```

### 5. 下载文件

```http
GET /upload/download/:fileId
```

### 6. 流式访问文件

```http
GET /upload/stream/:fileId
```

## 目录结构

```
uploads/
├── chunks/          # 分片文件存储
├── files/           # 合并后的文件存储（暂未使用）
└── metadata/        # 文件元数据存储
```

## 设计原理

### 分片去重机制

1. **分片独立存储**: 每个分片根据其MD5哈希值独立存储
2. **跨文件共享**: 相同内容的分片在不同文件间共享
3. **永不删除**: 分片文件永不删除，确保去重效果

### 文件合并优化

1. **虚拟合并**: 不进行真实的文件合并操作
2. **元数据记录**: 在数据库中记录文件的分片顺序
3. **流式访问**: 访问时动态合并分片流

### 并发控制

1. **任务队列**: 使用TaskQueue控制并发上传数量
2. **事件驱动**: 基于EventEmitter的事件驱动架构
3. **资源管理**: 合理控制内存和CPU使用

## 前端集成示例

```javascript
// 创建上传会话
const response = await fetch('/upload/create', {
  method: 'HEAD',
  headers: {
    'file-name': file.name,
    'file-size': file.size,
    'chunk-size': '5242880'
  }
});

const uploadToken = response.headers.get('Upload-Token');

// 分片上传
for (let i = 0; i < chunks.length; i++) {
  const formData = new FormData();
  formData.append('uploadToken', uploadToken);
  formData.append('chunkIndex', i);
  formData.append('chunkHash', chunks[i].hash);
  formData.append('chunk', chunks[i].blob);

  await fetch('/upload/chunk', {
    method: 'POST',
    body: formData
  });
}

// 文件合并
await fetch('/upload/merge', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    uploadToken,
    fileHash: fileHash,
    fileName: file.name,
    fileSize: file.size
  })
});
```

## 注意事项

1. **存储空间**: 分片文件会占用额外存储空间，但通过去重可以节省空间
2. **内存使用**: 大文件上传时注意内存使用，建议设置合适的chunk大小
3. **并发限制**: 默认并发数为4，可根据服务器性能调整
4. **超时设置**: 分片上传接口设置了5分钟超时，可根据需要调整

## 许可证

MIT License
