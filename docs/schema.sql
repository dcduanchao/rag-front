-- MySQL 5.7.8+（建议已有 5.7.44 环境），全新安装脚本。不自动删除旧表。
CREATE DATABASE IF NOT EXISTS rag_platform CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE rag_platform;

CREATE TABLE rag_knowledge_base (
    id BIGINT NOT NULL AUTO_INCREMENT COMMENT '知识库主键',
    name VARCHAR(128) NOT NULL COMMENT '知识库名称',
    description VARCHAR(512) DEFAULT NULL COMMENT '描述',
    status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' COMMENT 'ACTIVE/DELETING',
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='知识库';

CREATE TABLE rag_document (
    id BIGINT NOT NULL AUTO_INCREMENT COMMENT '文档主键',
    knowledge_base_id BIGINT NOT NULL COMMENT '知识库ID',
    name VARCHAR(255) NOT NULL COMMENT '文档名称',
    content LONGTEXT NOT NULL COMMENT '原始文本',
    strategy VARCHAR(32) NOT NULL DEFAULT 'fixed' COMMENT '切块策略',
    chunk_size INT NOT NULL DEFAULT 500 COMMENT '切块大小',
    overlap INT NOT NULL DEFAULT 50 COMMENT '重叠字符数',
    status VARCHAR(20) NOT NULL DEFAULT 'DRAFT' COMMENT '文档状态',
    error_message TEXT COMMENT '索引失败原因',
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    KEY idx_kb_created (knowledge_base_id, created_at),
    KEY idx_status_updated (status, updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='知识库文档';

CREATE TABLE rag_chunk (
    id BIGINT NOT NULL AUTO_INCREMENT COMMENT '切片主键',
    document_id BIGINT NOT NULL COMMENT '文档ID',
    chunk_index INT NOT NULL COMMENT '切片顺序，从0开始',
    content LONGTEXT NOT NULL COMMENT '切片正文',
    vector_id CHAR(36) NOT NULL COMMENT '独立Qdrant UUID，不是业务主键',
    index_status VARCHAR(20) NOT NULL DEFAULT 'PENDING' COMMENT 'PENDING/READY/FAILED',
    metadata JSON COMMENT '扩展检索属性',
    page_number INT DEFAULT NULL COMMENT '原文页码',
    parent_chunk_id BIGINT DEFAULT NULL COMMENT '父切片ID，预留',
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    UNIQUE KEY uk_doc_index (document_id, chunk_index),
    UNIQUE KEY uk_vector_id (vector_id),
    KEY idx_parent_chunk (parent_chunk_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='文档切片';
