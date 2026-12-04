package com.penx.messenger.service;

import org.junit.jupiter.api.Test;
import org.springframework.core.io.ByteArrayResource;
import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.util.Random;
import static org.junit.jupiter.api.Assertions.*;

class AttachmentPreviewAspectTest {
    @Test void extremePortraitFallsBackInsteadOfChangingTheDisplayedAspectRatio() throws Exception {
        var image = new BufferedImage(40, 3000, BufferedImage.TYPE_INT_RGB);
        var random = new Random(42);
        for (int y = 0; y < image.getHeight(); y++) for (int x = 0; x < image.getWidth(); x++) image.setRGB(x, y, random.nextInt(0x1000000));
        var output = new ByteArrayOutputStream();
        assertTrue(ImageIO.write(image, "png", output));
        image.flush();
        byte[] original = output.toByteArray();
        assertTrue(original.length >= 128 * 1024);
        assertNull(AttachmentPreview.create(() -> new ByteArrayResource(original), "image/png"));
    }
}
