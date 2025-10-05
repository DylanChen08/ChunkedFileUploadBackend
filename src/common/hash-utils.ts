import { createHash } from 'crypto';
import { createReadStream } from 'fs';

/**
 * 计算文件或数据的MD5哈希值
 * @param data 文件路径或Buffer数据
 * @returns Promise<string> MD5哈希值
 */
export async function calculateMD5(data: string | Buffer): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('md5');
    
    if (typeof data === 'string') {
      // 文件路径
      const stream = createReadStream(data);
      stream.on('data', (chunk) => hash.update(chunk));
      stream.on('end', () => resolve(hash.digest('hex')));
      stream.on('error', reject);
    } else {
      // Buffer数据
      hash.update(data);
      resolve(hash.digest('hex'));
    }
  });
}

/**
 * 计算分片的MD5哈希值
 * @param chunkData 分片数据
 * @returns Promise<string> MD5哈希值
 */
export async function calculateChunkHash(chunkData: Buffer): Promise<string> {
  return calculateMD5(chunkData);
}

/**
 * 验证文件完整性
 * @param filePath 文件路径
 * @param expectedHash 期望的哈希值
 * @returns Promise<boolean> 是否匹配
 */
export async function verifyFileHash(filePath: string, expectedHash: string): Promise<boolean> {
  const actualHash = await calculateMD5(filePath);
  return actualHash === expectedHash;
}
