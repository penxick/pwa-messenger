package com.penx.messenger.service;

import com.penx.messenger.exception.BadRequestException;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockMultipartFile;
import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import static org.junit.jupiter.api.Assertions.*;

class StoryMediaValidatorTest {
    @Test void acceptsRealImageByContentsRatherThanFilenameOrDeclaredMime() throws Exception {
        var bytes = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(2, 2, BufferedImage.TYPE_INT_RGB), "png", bytes);
        var file = new MockMultipartFile("file", "fixture.txt", "text/plain", bytes.toByteArray());
        assertEquals("image/png", StoryMediaValidator.validate(file));
    }

    @Test void rejectsEmptySpoofedAndOversizedFiles() {
        assertThrows(BadRequestException.class, () -> StoryMediaValidator.validate(
                new MockMultipartFile("file", "empty.png", "image/png", new byte[0])));
        assertThrows(BadRequestException.class, () -> StoryMediaValidator.validate(
                new MockMultipartFile("file", "fake.png", "image/png", new byte[]{1, 2, 3})));
        assertThrows(BadRequestException.class, () -> StoryMediaValidator.validate(
                new MockMultipartFile("file", "huge.png", "image/png", new byte[(int) StoryMediaValidator.MAX_BYTES + 1])));
    }
}
