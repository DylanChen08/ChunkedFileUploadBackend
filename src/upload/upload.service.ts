import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { v4 as uuidv4 } from 'uuid';
import * as fs from 'fs-extra';
import * as path from 'path';
import { TaskQueue } from '../common/task-queue';
import { calculateChunkHash, calculateMD5 } from '../common/hash-utils';
import {
  FileInfo,
  ChunkUploadRequest,
  ChunkUploadResponse,
  FileMergeRequest,
  FileMergeResponse,
  HashCheckRequest,
  HashCheckResponse,
  FileChunk,
} from '../common/file-chunk';

@Injectable()
export class UploadService {
  private readonly uploadDir = path.join(process.cwd(), 'uploads');
  private readonly chunksDir = path.join(this.uploadDir, 'chunks');
  private readonly filesDir = path.join(this.uploadDir, 'files');
  private readonly metadataDir = path.join(this.uploadDir, 'metadata');
  
  // 内存中的文件信息缓存
  private fileCache = new Map<string, FileInfo>();
  
  // 任务队列用于并发处理
  private taskQueue = new TaskQueue(4);

  constructor() {
    this.initializeDirectories();
  }

  /**
   * 初始化目录结构
   */
  private async initializeDirectories() {
    await fs.ensureDir(this.uploadDir);
    await fs.ensureDir(this.chunksDir);
    await fs.ensureDir(this.filesDir);
    await fs.ensureDir(this.metadataDir);
  }

  /**
   * 创建文件上传会话
   */
  async createFile(
    fileName: string,
    fileSize: number,
    chunkSize: number,
  ): Promise<{ uploadToken: string; chunkSize: number }> {
    const uploadToken = uuidv4();
    const fileId = uuidv4();
    
    const fileInfo: FileInfo = {
      id: fileId,
      name: fileName,
      size: fileSize,
      hash: '',
      chunkSize,
      chunks: [],
      status: 'uploading',
      uploadToken,
      createdAt: new Date(),
    };

    // 保存到缓存
    this.fileCache.set(uploadToken, fileInfo);
    
    // 保存元数据到文件
    await this.saveFileMetadata(fileInfo);

    return { uploadToken, chunkSize };
  }

  /**
   * Hash校验
   */
  async checkHash(request: HashCheckRequest): Promise<HashCheckResponse> {
    const fileInfo = this.fileCache.get(request.uploadToken);
    if (!fileInfo) {
      throw new NotFoundException('上传会话不存在');
    }

    if (request.type === 'chunk') {
      // 分片hash校验
      const chunkExists = await this.checkChunkExists(request.hash);
      return { hasFile: chunkExists };
    } else {
      // 文件hash校验
      const existingFile = await this.findFileByHash(request.hash);
      if (existingFile) {
        return {
          hasFile: true,
          url: `/upload/download/${existingFile.id}`,
        };
      }

      // 返回还需要上传的分片
      const uploadedChunks = await this.getUploadedChunks(fileInfo.id);
      const totalChunks = Math.ceil(fileInfo.size / fileInfo.chunkSize);
      const rest: number[] = [];
      
      for (let i = 0; i < totalChunks; i++) {
        if (!uploadedChunks.includes(i)) {
          rest.push(i);
        }
      }

      return {
        hasFile: false,
        rest,
      };
    }
  }

  /**
   * 上传分片
   */
  async uploadChunk(request: ChunkUploadRequest): Promise<ChunkUploadResponse> {
    const fileInfo = this.fileCache.get(request.uploadToken);
    if (!fileInfo) {
      throw new NotFoundException('上传会话不存在');
    }

    // 验证分片hash
    const calculatedHash = await calculateChunkHash(request.chunkData);
    if (calculatedHash !== request.chunkHash) {
      throw new BadRequestException('分片hash校验失败');
    }

    // 检查分片是否已存在
    const chunkExists = await this.checkChunkExists(request.chunkHash);
    if (chunkExists) {
      return {
        success: true,
        message: '分片已存在',
        chunkHash: request.chunkHash,
      };
    }

    // 保存分片
    const chunkPath = path.join(this.chunksDir, `${request.chunkHash}.chunk`);
    await fs.writeFile(chunkPath, request.chunkData);

    // 更新文件信息
    const chunk: FileChunk = {
      hash: request.chunkHash,
      index: request.chunkIndex,
      size: request.chunkData.length,
      start: request.chunkIndex * fileInfo.chunkSize,
      end: Math.min((request.chunkIndex + 1) * fileInfo.chunkSize, fileInfo.size),
    };

    fileInfo.chunks.push(chunk);
    this.fileCache.set(request.uploadToken, fileInfo);
    await this.saveFileMetadata(fileInfo);

    return {
      success: true,
      message: '分片上传成功',
      chunkHash: request.chunkHash,
    };
  }

  /**
   * 合并文件
   */
  async mergeFile(request: FileMergeRequest): Promise<FileMergeResponse> {
    const fileInfo = this.fileCache.get(request.uploadToken);
    if (!fileInfo) {
      throw new NotFoundException('上传会话不存在');
    }

    // 验证文件hash
    const calculatedHash = await this.calculateFileHash(fileInfo);
    if (calculatedHash !== request.fileHash) {
      throw new BadRequestException('文件hash校验失败');
    }

    // 检查所有分片是否已上传
    const totalChunks = Math.ceil(fileInfo.size / fileInfo.chunkSize);
    const uploadedChunks = await this.getUploadedChunks(fileInfo.id);
    
    if (uploadedChunks.length !== totalChunks) {
      throw new BadRequestException('分片未完全上传');
    }

    // 更新文件信息
    fileInfo.hash = request.fileHash;
    fileInfo.name = request.fileName;
    fileInfo.status = 'completed';
    fileInfo.completedAt = new Date();
    fileInfo.url = `/upload/download/${fileInfo.id}`;

    // 保存最终文件信息
    await this.saveFileMetadata(fileInfo);
    
    // 从缓存中移除
    this.fileCache.delete(request.uploadToken);

    return {
      success: true,
      message: '文件合并成功',
      fileId: fileInfo.id,
      url: fileInfo.url,
    };
  }

  /**
   * 获取文件信息
   */
  async getFileInfo(fileId: string): Promise<FileInfo> {
    const fileInfo = await this.loadFileMetadata(fileId);
    if (!fileInfo) {
      throw new NotFoundException('文件不存在');
    }
    return fileInfo;
  }

  /**
   * 获取文件流
   */
  async getFileStream(fileId: string): Promise<{
    stream: NodeJS.ReadableStream;
    fileName: string;
    fileSize: number;
  } | null> {
    const fileInfo = await this.loadFileMetadata(fileId);
    if (!fileInfo || fileInfo.status !== 'completed') {
      return null;
    }

    // 创建合并流
    const { PassThrough } = require('stream');
    const mergedStream = new PassThrough();
    
    // 使用任务队列并发读取分片
    const chunks = fileInfo.chunks.sort((a, b) => a.index - b.index);
    
    this.taskQueue.addAndStart(
      ...chunks.map(chunk => 
        new Task(async () => {
          const chunkPath = path.join(this.chunksDir, `${chunk.hash}.chunk`);
          if (await fs.pathExists(chunkPath)) {
            const chunkStream = fs.createReadStream(chunkPath);
            chunkStream.pipe(mergedStream, { end: false });
            chunkStream.on('end', () => {
              if (chunk.index === chunks.length - 1) {
                mergedStream.end();
              }
            });
          }
        })
      )
    );

    return {
      stream: mergedStream,
      fileName: fileInfo.name,
      fileSize: fileInfo.size,
    };
  }

  /**
   * 检查分片是否存在
   */
  private async checkChunkExists(chunkHash: string): Promise<boolean> {
    const chunkPath = path.join(this.chunksDir, `${chunkHash}.chunk`);
    return await fs.pathExists(chunkPath);
  }

  /**
   * 根据hash查找文件
   */
  private async findFileByHash(hash: string): Promise<FileInfo | null> {
    const metadataFiles = await fs.readdir(this.metadataDir);
    
    for (const file of metadataFiles) {
      const filePath = path.join(this.metadataDir, file);
      const fileInfo: FileInfo = await fs.readJson(filePath);
      if (fileInfo.hash === hash && fileInfo.status === 'completed') {
        return fileInfo;
      }
    }
    
    return null;
  }

  /**
   * 获取已上传的分片索引
   */
  private async getUploadedChunks(fileId: string): Promise<number[]> {
    const fileInfo = await this.loadFileMetadata(fileId);
    if (!fileInfo) {
      return [];
    }
    return fileInfo.chunks.map(chunk => chunk.index);
  }

  /**
   * 计算文件hash
   */
  private async calculateFileHash(fileInfo: FileInfo): Promise<string> {
    const chunks = fileInfo.chunks.sort((a, b) => a.index - b.index);
    const crypto = require('crypto');
    const hash = crypto.createHash('md5');
    
    for (const chunk of chunks) {
      const chunkPath = path.join(this.chunksDir, `${chunk.hash}.chunk`);
      if (await fs.pathExists(chunkPath)) {
        const chunkData = await fs.readFile(chunkPath);
        hash.update(chunkData);
      }
    }
    
    return hash.digest('hex');
  }

  /**
   * 保存文件元数据
   */
  private async saveFileMetadata(fileInfo: FileInfo): Promise<void> {
    const metadataPath = path.join(this.metadataDir, `${fileInfo.id}.json`);
    await fs.writeJson(metadataPath, fileInfo, { spaces: 2 });
  }

  /**
   * 加载文件元数据
   */
  private async loadFileMetadata(fileId: string): Promise<FileInfo | null> {
    const metadataPath = path.join(this.metadataDir, `${fileId}.json`);
    if (await fs.pathExists(metadataPath)) {
      return await fs.readJson(metadataPath);
    }
    return null;
  }
}
