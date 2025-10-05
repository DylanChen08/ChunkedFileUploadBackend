import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { ValidationPipe } from '@nestjs/common';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  // 启用CORS
  app.enableCors({
    origin: true, // 允许所有来源，生产环境应该设置具体的域名
    methods: ['GET', 'POST', 'HEAD', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'Upload-Token',
      'Upload-Hash',
      'Upload-Hash-Type',
      'File-Name',
      'File-Size',
      'Chunk-Size',
      'Chunk-Index',
      'Chunk-Hash',
    ],
    credentials: true,
  });

  // 全局验证管道
  app.useGlobalPipes(new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  }));

  // 设置请求体大小限制（用于大文件上传）
  app.use((req, res, next) => {
    if (req.url.includes('/upload/chunk')) {
      // 分片上传接口，设置较大的限制
      req.setTimeout(300000); // 5分钟超时
    }
    next();
  });

  const port = process.env.PORT || 3000;
  await app.listen(port);
  
  console.log(`🚀 大文件上传服务器已启动`);
  console.log(`📁 上传目录: ${process.cwd()}/uploads`);
  console.log(`🌐 服务地址: http://localhost:${port}`);
  console.log(`📋 API文档:`);
  console.log(`   HEAD /upload/create - 创建文件上传会话`);
  console.log(`   POST /upload/hash-check - Hash校验`);
  console.log(`   POST /upload/chunk - 分片上传`);
  console.log(`   POST /upload/merge - 文件合并`);
  console.log(`   GET  /upload/download/:fileId - 下载文件`);
  console.log(`   GET  /upload/stream/:fileId - 流式访问文件`);
}

bootstrap();
