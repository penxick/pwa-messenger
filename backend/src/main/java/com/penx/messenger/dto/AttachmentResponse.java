package com.penx.messenger.dto;

import com.penx.messenger.enums.AttachmentType;

public class AttachmentResponse {

    private Long id;
    private String fileName;
    private String storedName;
    private String contentType;
    private Long fileSize;
    private AttachmentType attachmentType;
    private String url;
    private String previewUrl;
    private String posterUrl;
    private Integer mediaDurationSeconds;

    public AttachmentResponse() {
    }

    public AttachmentResponse(Long id, String fileName, String storedName, String contentType,
                              Long fileSize, AttachmentType attachmentType, String url) {
        this.id = id;
        this.fileName = fileName;
        this.storedName = storedName;
        this.contentType = contentType;
        this.fileSize = fileSize;
        this.attachmentType = attachmentType;
        this.url = url;
    }

    public Long getId() {
        return id;
    }

    public String getFileName() {
        return fileName;
    }

    public String getStoredName() {
        return storedName;
    }

    public String getContentType() {
        return contentType;
    }

    public Long getFileSize() {
        return fileSize;
    }

    public AttachmentType getAttachmentType() {
        return attachmentType;
    }

    public String getUrl() {
        return url;
    }

    public String getPreviewUrl() {
        return previewUrl;
    }
    public String getPosterUrl() { return posterUrl; }
    public void setPosterUrl(String value) { posterUrl = value; }
    public Integer getMediaDurationSeconds() { return mediaDurationSeconds; }
    public void setMediaDurationSeconds(Integer value) { mediaDurationSeconds = value; }

    public void setId(Long id) {
        this.id = id;
    }

    public void setFileName(String fileName) {
        this.fileName = fileName;
    }

    public void setStoredName(String storedName) {
        this.storedName = storedName;
    }

    public void setContentType(String contentType) {
        this.contentType = contentType;
    }

    public void setFileSize(Long fileSize) {
        this.fileSize = fileSize;
    }

    public void setAttachmentType(AttachmentType attachmentType) {
        this.attachmentType = attachmentType;
    }

    public void setUrl(String url) {
        this.url = url;
    }

    public void setPreviewUrl(String previewUrl) {
        this.previewUrl = previewUrl;
    }
}
