/**
 * 大文件分片上传前端集成示例
 * 基于文档中的技术方案实现
 */

class ChunkedFileUploader {
  constructor(options = {}) {
    this.apiBase = options.apiBase || 'http://localhost:3000';
    this.chunkSize = options.chunkSize || 5 * 1024 * 1024; // 5MB
    this.concurrency = options.concurrency || 4; // 并发数
    this.uploadToken = null;
    this.file = null;
    this.chunks = [];
    this.uploadedChunks = 0;
    this.isUploading = false;
    this.isPaused = false;
    
    // 事件发射器
    this.events = new Map();
  }

  // 事件监听
  on(event, callback) {
    if (!this.events.has(event)) {
      this.events.set(event, new Set());
    }
    this.events.get(event).add(callback);
  }

  // 触发事件
  emit(event, ...args) {
    if (this.events.has(event)) {
      this.events.get(event).forEach(callback => callback(...args));
    }
  }

  // 开始上传
  async upload(file) {
    if (this.isUploading) {
      throw new Error('正在上传中，请勿重复操作');
    }

    this.file = file;
    this.isUploading = true;
    this.isPaused = false;
    this.uploadedChunks = 0;

    try {
      this.emit('start', { fileName: file.name, fileSize: file.size });
      
      // 1. 创建上传会话
      await this.createUploadSession();
      
      // 2. 分片文件
      this.createChunks();
      
      // 3. 开始上传分片
      await this.uploadChunks();
      
      // 4. 合并文件
      const result = await this.mergeFile();
      
      this.emit('complete', result);
      return result;
      
    } catch (error) {
      this.emit('error', error);
      throw error;
    } finally {
      this.isUploading = false;
    }
  }

  // 创建上传会话
  async createUploadSession() {
    this.emit('progress', { type: 'createSession', message: '创建上传会话...' });
    
    const response = await fetch(`${this.apiBase}/upload/create`, {
      method: 'HEAD',
      headers: {
        'file-name': this.file.name,
        'file-size': this.file.size.toString(),
        'chunk-size': this.chunkSize.toString()
      }
    });

    if (!response.ok) {
      throw new Error(`创建上传会话失败: ${response.statusText}`);
    }

    this.uploadToken = response.headers.get('Upload-Token');
    this.emit('progress', { type: 'sessionCreated', uploadToken: this.uploadToken });
  }

  // 分片文件
  createChunks() {
    this.chunks = [];
    const chunkCount = Math.ceil(this.file.size / this.chunkSize);
    
    for (let i = 0; i < chunkCount; i++) {
      const start = i * this.chunkSize;
      const end = Math.min(start + this.chunkSize, this.file.size);
      this.chunks.push({
        index: i,
        start,
        end,
        blob: this.file.slice(start, end),
        hash: '',
        uploaded: false
      });
    }
    
    this.emit('progress', { 
      type: 'chunksCreated', 
      chunkCount: this.chunks.length,
      chunkSize: this.chunkSize 
    });
  }

  // 上传分片
  async uploadChunks() {
    const taskQueue = [];
    
    // 创建上传任务
    for (const chunk of this.chunks) {
      if (this.isPaused) break;
      
      taskQueue.push(this.uploadChunk(chunk));
    }
    
    // 并发控制
    const concurrency = Math.min(this.concurrency, taskQueue.length);
    const results = [];
    
    for (let i = 0; i < taskQueue.length; i += concurrency) {
      const batch = taskQueue.slice(i, i + concurrency);
      const batchResults = await Promise.all(batch);
      results.push(...batchResults);
      
      if (this.isPaused) break;
    }
    
    return results;
  }

  // 上传单个分片
  async uploadChunk(chunk) {
    try {
      // 计算分片hash
      if (!chunk.hash) {
        chunk.hash = await this.calculateChunkHash(chunk.blob);
      }
      
      // 检查分片是否已存在
      const exists = await this.checkChunkExists(chunk.hash);
      if (exists) {
        chunk.uploaded = true;
        this.uploadedChunks++;
        this.emit('progress', { 
          type: 'chunkSkipped', 
          index: chunk.index,
          hash: chunk.hash,
          progress: (this.uploadedChunks / this.chunks.length) * 100
        });
        return;
      }
      
      // 上传分片
      const formData = new FormData();
      formData.append('uploadToken', this.uploadToken);
      formData.append('chunkIndex', chunk.index.toString());
      formData.append('chunkHash', chunk.hash);
      formData.append('chunk', chunk.blob);
      
      const response = await fetch(`${this.apiBase}/upload/chunk`, {
        method: 'POST',
        body: formData
      });
      
      const result = await response.json();
      
      if (!result.success) {
        throw new Error(result.message);
      }
      
      chunk.uploaded = true;
      this.uploadedChunks++;
      
      this.emit('progress', { 
        type: 'chunkUploaded', 
        index: chunk.index,
        hash: chunk.hash,
        progress: (this.uploadedChunks / this.chunks.length) * 100
      });
      
    } catch (error) {
      this.emit('error', { 
        type: 'chunkError', 
        index: chunk.index, 
        error: error.message 
      });
      throw error;
    }
  }

  // 检查分片是否存在
  async checkChunkExists(hash) {
    const response = await fetch(`${this.apiBase}/upload/hash-check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        uploadToken: this.uploadToken,
        hash,
        type: 'chunk'
      })
    });
    
    const result = await response.json();
    return result.hasFile;
  }

  // 合并文件
  async mergeFile() {
    this.emit('progress', { type: 'merging', message: '合并文件...' });
    
    // 计算文件hash
    const fileHash = await this.calculateFileHash();
    
    const response = await fetch(`${this.apiBase}/upload/merge`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        uploadToken: this.uploadToken,
        fileHash,
        fileName: this.file.name,
        fileSize: this.file.size
      })
    });
    
    const result = await response.json();
    
    if (!result.success) {
      throw new Error(result.message);
    }
    
    this.emit('progress', { type: 'merged', result });
    return result;
  }

  // 计算分片hash
  async calculateChunkHash(blob) {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        const buffer = e.target.result;
        const hash = CryptoJS.MD5(CryptoJS.lib.WordArray.create(buffer)).toString();
        resolve(hash);
      };
      reader.readAsArrayBuffer(blob);
    });
  }

  // 计算文件hash
  async calculateFileHash() {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        const buffer = e.target.result;
        const hash = CryptoJS.MD5(CryptoJS.lib.WordArray.create(buffer)).toString();
        resolve(hash);
      };
      reader.readAsArrayBuffer(this.file);
    });
  }

  // 暂停上传
  pause() {
    this.isPaused = true;
    this.emit('pause');
  }

  // 继续上传
  resume() {
    if (!this.isUploading || !this.isPaused) return;
    
    this.isPaused = false;
    this.emit('resume');
    
    // 继续上传未完成的分片
    this.uploadChunks().then(() => {
      if (!this.isPaused) {
        this.mergeFile();
      }
    });
  }

  // 取消上传
  cancel() {
    this.isUploading = false;
    this.isPaused = true;
    this.emit('cancel');
  }
}

// 使用示例
document.addEventListener('DOMContentLoaded', () => {
  const fileInput = document.getElementById('fileInput');
  const uploadButton = document.getElementById('uploadButton');
  const pauseButton = document.getElementById('pauseButton');
  const resumeButton = document.getElementById('resumeButton');
  const progressBar = document.getElementById('progressBar');
  const progressText = document.getElementById('progressText');
  const logArea = document.getElementById('logArea');

  const uploader = new ChunkedFileUploader({
    apiBase: 'http://localhost:3000',
    chunkSize: 5 * 1024 * 1024, // 5MB
    concurrency: 4
  });

  // 监听事件
  uploader.on('start', (data) => {
    log(`开始上传: ${data.fileName} (${formatFileSize(data.fileSize)})`);
    uploadButton.disabled = true;
    pauseButton.disabled = false;
  });

  uploader.on('progress', (data) => {
    if (data.progress !== undefined) {
      progressBar.style.width = data.progress + '%';
      progressText.textContent = Math.round(data.progress) + '%';
    }
    
    if (data.type === 'chunkUploaded') {
      log(`分片 ${data.index + 1} 上传成功 (${data.progress.toFixed(1)}%)`);
    } else if (data.type === 'chunkSkipped') {
      log(`分片 ${data.index + 1} 已存在，跳过上传`);
    }
  });

  uploader.on('complete', (result) => {
    log(`上传完成！文件ID: ${result.fileId}`);
    log(`下载链接: ${result.url}`);
    uploadButton.disabled = false;
    pauseButton.disabled = true;
    resumeButton.disabled = true;
  });

  uploader.on('error', (error) => {
    log(`上传失败: ${error.message || error}`);
    uploadButton.disabled = false;
    pauseButton.disabled = true;
    resumeButton.disabled = true;
  });

  uploader.on('pause', () => {
    log('上传已暂停');
    pauseButton.disabled = true;
    resumeButton.disabled = false;
  });

  uploader.on('resume', () => {
    log('继续上传...');
    pauseButton.disabled = false;
    resumeButton.disabled = true;
  });

  // 事件处理
  uploadButton.addEventListener('click', async () => {
    const file = fileInput.files[0];
    if (!file) {
      alert('请选择文件');
      return;
    }

    try {
      await uploader.upload(file);
    } catch (error) {
      console.error('上传失败:', error);
    }
  });

  pauseButton.addEventListener('click', () => {
    uploader.pause();
  });

  resumeButton.addEventListener('click', () => {
    uploader.resume();
  });

  // 工具函数
  function log(message) {
    const timestamp = new Date().toLocaleTimeString();
    logArea.innerHTML += `<div>[${timestamp}] ${message}</div>`;
    logArea.scrollTop = logArea.scrollHeight;
  }

  function formatFileSize(bytes) {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  }
});

// 引入CryptoJS
// <script src="https://cdnjs.cloudflare.com/ajax/libs/crypto-js/4.1.1/crypto-js.min.js"></script>
