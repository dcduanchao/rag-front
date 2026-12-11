CREATE DATABASE IF NOT EXISTS rag_platform CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
USE rag_platform;
CREATE TABLE rag_knowledge_base (
 id CHAR(36) PRIMARY KEY, name VARCHAR(128) NOT NULL, description VARCHAR(512),
 status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE', created_at DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3)
);
CREATE TABLE rag_document (
 id CHAR(36) PRIMARY KEY, knowledge_base_id CHAR(36) NOT NULL, name VARCHAR(255) NOT NULL,
 content LONGTEXT NOT NULL, strategy VARCHAR(32) NOT NULL, chunk_size INT NOT NULL, overlap INT NOT NULL,
 status VARCHAR(20) NOT NULL DEFAULT 'DRAFT', error_message TEXT,
 created_at DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3),
 updated_at DATETIME(3) DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
 FOREIGN KEY (knowledge_base_id) REFERENCES rag_knowledge_base(id)
);
CREATE TABLE rag_chunk (
 id CHAR(36) PRIMARY KEY, document_id CHAR(36) NOT NULL, chunk_index INT NOT NULL,
 content LONGTEXT NOT NULL, index_status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
 metadata JSON, page_number INT, parent_chunk_id CHAR(36),
 UNIQUE KEY uk_doc_index(document_id,chunk_index),
 FOREIGN KEY(document_id) REFERENCES rag_document(id)
);
