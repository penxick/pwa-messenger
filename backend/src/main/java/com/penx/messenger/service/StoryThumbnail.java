package com.penx.messenger.service;

import com.penx.messenger.exception.BadRequestException;
import org.springframework.web.multipart.MultipartFile;
import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.*;
import java.nio.file.*;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;

final class StoryThumbnail {
    private static final Semaphore SLOTS = new Semaphore(2);
    private StoryThumbnail() {}

    static byte[] create(MultipartFile file, String mime) throws IOException {
        if (!SLOTS.tryAcquire()) throw new BadRequestException("Подготовка истории занята, попробуйте позже");
        try { return mime.startsWith("image/") ? image(file) : video(file,mime); }
        finally { SLOTS.release(); }
    }

    private static byte[] image(MultipartFile file) throws IOException {
        try (var raw=file.getInputStream(); var input=new javax.imageio.stream.MemoryCacheImageInputStream(raw)) {
            var readers=ImageIO.getImageReaders(input);
            if (!readers.hasNext()) throw new BadRequestException("Повреждённое изображение");
            var reader=readers.next();
            try {
                reader.setInput(input,true,true);
                int width=reader.getWidth(0),height=reader.getHeight(0);
                if (width<=0 || height<=0 || (long)width*height>20_000_000) throw new BadRequestException("Размер изображения недопустим");
                var params=reader.getDefaultReadParam(); int sample=Math.max(1,Math.max(width,height)/320);
                params.setSourceSubsampling(sample,sample,0,0);
                BufferedImage decoded=reader.read(0,params);
                double scale=Math.min(1d,320d/Math.max(decoded.getWidth(),decoded.getHeight()));
                int w=Math.max(1,(int)Math.round(decoded.getWidth()*scale)),h=Math.max(1,(int)Math.round(decoded.getHeight()*scale));
                var outImage=new BufferedImage(w,h,BufferedImage.TYPE_INT_RGB);
                var graphics=outImage.createGraphics();
                try { graphics.drawImage(decoded,0,0,w,h,null); } finally { graphics.dispose(); decoded.flush(); }
                try (var bytes=new ByteArrayOutputStream()) {
                    if (!ImageIO.write(outImage,"jpeg",bytes)) throw new IOException("jpeg writer unavailable");
                    return bounded(bytes.toByteArray());
                } finally { outImage.flush(); }
            } finally { reader.dispose(); }
        }
    }

    private static byte[] video(MultipartFile file,String mime) throws IOException {
        Path dir=Path.of(System.getProperty("java.io.tmpdir")),input=null,output=null;
        Process process=null;
        try {
            input=PrivateSpool.create(dir); output=PrivateSpool.create(dir);
            try (var source=file.getInputStream(); var dest=Files.newOutputStream(input)) {
                byte[] buf=new byte[65536]; int n; long total=0;
                while ((n=source.read(buf))!=-1) { total+=n; if (total>StoryMediaValidator.MAX_BYTES) throw new IOException("file too large"); dest.write(buf,0,n); }
            }
            var command=new ArrayList<>(List.of("ffmpeg","-nostdin","-hide_banner","-loglevel","error","-protocol_whitelist","file,pipe","-threads","1","-max_alloc","67108864"));
            if (mime.equals("video/mp4")) command.addAll(List.of("-enable_drefs","0","-f","mov"));
            else command.addAll(List.of("-f","matroska,webm"));
            command.addAll(List.of("-i",input.toString(),"-frames:v","1","-vf","scale=w='min(320,iw)':h='min(320,ih)':force_original_aspect_ratio=decrease","-c:v","mjpeg","-threads","1","-f","image2","-y",output.toString()));
            process=new ProcessBuilder(command).redirectOutput(ProcessBuilder.Redirect.DISCARD).redirectError(ProcessBuilder.Redirect.DISCARD).start();
            if (!process.waitFor(20,TimeUnit.SECONDS) || process.exitValue()!=0 || Files.size(output)>512*1024) throw new IOException("thumbnail generation failed");
            return bounded(Files.readAllBytes(output));
        } catch (InterruptedException ex) { Thread.currentThread().interrupt(); throw new IOException("thumbnail interrupted",ex); }
        finally {
            if (process!=null && process.isAlive()) process.destroyForcibly();
            if (input!=null) Files.deleteIfExists(input);
            if (output!=null) Files.deleteIfExists(output);
        }
    }

    private static byte[] bounded(byte[] bytes) throws IOException {
        if (bytes.length<4 || bytes.length>512*1024 || (bytes[0]&255)!=255 || (bytes[1]&255)!=216) throw new IOException("invalid thumbnail");
        return bytes;
    }
}
