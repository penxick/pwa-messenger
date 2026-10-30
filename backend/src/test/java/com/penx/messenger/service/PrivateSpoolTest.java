package com.penx.messenger.service;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import java.nio.file.*;
import java.nio.file.attribute.*;
import static org.junit.jupiter.api.Assertions.*;

class PrivateSpoolTest {
    @TempDir Path directory;

    @Test void createdFileAllowsOnlyCurrentUserBeforeFirstWrite() throws Exception {
        Path file = PrivateSpool.create(directory);
        try {
            assertEquals(0, Files.size(file));
            var store = Files.getFileStore(file);
            if (store.supportsFileAttributeView(PosixFileAttributeView.class)) {
                assertEquals(PosixFilePermissions.fromString("rw-------"), Files.getPosixFilePermissions(file));
            } else {
                var acl = Files.getFileAttributeView(file, AclFileAttributeView.class).getAcl();
                var current = file.getFileSystem().getUserPrincipalLookupService()
                    .lookupPrincipalByName(System.getProperty("user.name"));
                assertEquals(1, acl.size(), "No inherited grants to other principals");
                assertEquals(current, acl.getFirst().principal());
                assertEquals(AclEntryType.ALLOW, acl.getFirst().type());
                assertTrue(acl.getFirst().permissions().contains(AclEntryPermission.READ_DATA));
                assertTrue(acl.getFirst().permissions().contains(AclEntryPermission.WRITE_DATA));
            }
            Files.writeString(file, "synthetic plaintext");
            assertEquals("synthetic plaintext", Files.readString(file));
        } finally { Files.deleteIfExists(file); }
    }
}
