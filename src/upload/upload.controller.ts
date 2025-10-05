import {
  Controller,
  Post,
  Get,
  Head,
  Body,
  Param,
  Res,
  Headers,
  UseInterceptors,
  UploadedFile,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Response } from 'express';
import { UploadService } from './upload.service';
import {
  ChunkUploadRequest,
  ChunkUploadResponse,
  FileMergeRequest,
  FileMergeResponse,
  HashCheckRequest,
  HashCheckResponse,
} from '../common/file-chunk';

@Controller('upload')
export class UploadController {
  constructor(private readonly uploadService: UploadService) {}

  /**
   * 创建文件上传会话
   * HEAD /upload/create
   */
  @Head('create')
  async createFile(
    @Headers('file-name') fileName: string,
    @Headers('file-size') fileSize: string,
    @Headers('chunk-size') chunkSize: string,
    @Res() res: Response,
  ) {
    if (!fileName || !fileSize || !chunkSize) {
      throw new BadRequestException('缺少必要参数: file-name, file-size, chunk-size');
    }

    const result = await this.uploadService.createFile(
      fileName,
      parseInt(fileSize),
      parseInt(chunkSize),
    );

    res.set({
      'Upload-Token': result.uploadToken,
      'Chunk-Size': result.chunkSize.toString(),
    });

    res.status(200).end();
  }

  /**
   * Hash校验接口
   * POST /upload/hash-check
   */
  @Post('hash-check')
  async checkHash(@Body() request: HashCheckRequest): Promise<HashCheckResponse> {
    return await this.uploadService.checkHash(request);
  }

  /**
   * 分片上传接口
   * POST /upload/chunk
   */
  @Post('chunk')
  @UseInterceptors(FileInterceptor('chunk'))
  async uploadChunk(
    @UploadedFile() file: Express.Multer.File,
    @Body() body: any,
  ): Promise<ChunkUploadResponse> {
    if (!file) {
      throw new BadRequestException('未找到分片文件');
    }

    const request: ChunkUploadRequest = {
      uploadToken: body.uploadToken,
      chunkIndex: parseInt(body.chunkIndex),
      chunkHash: body.chunkHash,
      chunkData: file.buffer,
    };

    return await this.uploadService.uploadChunk(request);
  }

  /**
   * 文件合并接口
   * POST /upload/merge
   */
  @Post('merge')
  async mergeFile(@Body() request: FileMergeRequest): Promise<FileMergeResponse> {
    return await this.uploadService.mergeFile(request);
  }

  /**
   * 获取文件信息
   * GET /upload/file/:fileId
   */
  @Get('file/:fileId')
  async getFileInfo(@Param('fileId') fileId: string) {
    return await this.uploadService.getFileInfo(fileId);
  }

  /**
   * 下载文件
   * GET /upload/download/:fileId
   */
  @Get('download/:fileId')
  async downloadFile(@Param('fileId') fileId: string, @Res() res: Response) {
    const fileStream = await this.uploadService.getFileStream(fileId);
    
    if (!fileStream) {
      throw new NotFoundException('文件不存在');
    }

    res.set({
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': `attachment; filename="${fileStream.fileName}"`,
    });

    fileStream.stream.pipe(res);
  }

  /**
   * 获取文件流（用于在线预览）
   * GET /upload/stream/:fileId
   */
  @Get('stream/:fileId')
  async streamFile(@Param('fileId') fileId: string, @Res() res: Response) {
    const fileStream = await this.uploadService.getFileStream(fileId);
    
    if (!fileStream) {
      throw new NotFoundException('文件不存在');
    }

    res.set({
      'Content-Type': 'application/octet-stream',
      'Content-Length': fileStream.fileSize.toString(),
    });

    fileStream.stream.pipe(res);
  }
}
