/**
 * 文件分片接口
 */
export interface FileChunk {
  hash: string; // 分片的hash值
  index: number; // 分片在文件中的索引
  size: number; // 分片大小
  start: number; // 分片的起始位置
  end: number; // 分片的结束位置
}

/**
 * 文件信息接口
 */
export interface FileInfo {
  id: string; // 文件唯一标识
  name: string; // 文件名
  size: number; // 文件大小
  hash: string; // 文件整体hash
  chunkSize: number; // 分片大小
  chunks: FileChunk[]; // 分片列表
  status: 'uploading' | 'completed' | 'failed'; // 文件状态
  uploadToken: string; // 上传token
  createdAt: Date; // 创建时间
  completedAt?: Date; // 完成时间
  url?: string; // 文件访问URL
}

/**
 * 分片上传请求接口
 */
export interface ChunkUploadRequest {
  uploadToken: string; // 上传token
  chunkIndex: number; // 分片索引
  chunkHash: string; // 分片hash
  chunkData: Buffer; // 分片数据
}

/**
 * 分片上传响应接口
 */
export interface ChunkUploadResponse {
  success: boolean;
  message?: string;
  chunkHash: string;
}

/**
 * 文件合并请求接口
 */
export interface FileMergeRequest {
  uploadToken: string; // 上传token
  fileHash: string; // 文件整体hash
  fileName: string; // 文件名
  fileSize: number; // 文件大小
}

/**
 * 文件合并响应接口
 */
export interface FileMergeResponse {
  success: boolean;
  message?: string;
  fileId: string;
  url: string;
}

/**
 * Hash校验请求接口
 */
export interface HashCheckRequest {
  uploadToken: string; // 上传token
  hash: string; // hash值
  type: 'chunk' | 'file'; // 类型
}

/**
 * Hash校验响应接口
 */
export interface HashCheckResponse {
  hasFile: boolean; // 是否已存在
  rest?: number[]; // 剩余未上传的分片索引（仅文件hash校验时）
  url?: string; // 文件访问URL（仅文件hash校验时）
}
