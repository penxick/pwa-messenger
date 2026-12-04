package com.penx.messenger.service;

import java.io.IOException;
import java.nio.file.*;
import java.nio.file.attribute.*;
import java.util.*;

/** Create private files atomically, before any plaintext can be written. */
final class PrivateSpool {
    private PrivateSpool() {}

    static Path create(Path directory) throws IOException {
        var store = Files.getFileStore(directory);
        if (store.supportsFileAttributeView(PosixFileAttributeView.class)) {
            return Files.createTempFile(directory, "penx-decrypted-", ".tmp",
                PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString("rw-------")));
        }
        if (store.supportsFileAttributeView(AclFileAttributeView.class)) {
            var user = directory.getFileSystem().getUserPrincipalLookupService()
                .lookupPrincipalByName(System.getProperty("user.name"));
            var entry = AclEntry.newBuilder().setType(AclEntryType.ALLOW).setPrincipal(user)
                .setPermissions(EnumSet.allOf(AclEntryPermission.class)).build();
            FileAttribute<List<AclEntry>> attribute = new FileAttribute<>() {
                public String name() { return "acl:acl"; }
                public List<AclEntry> value() { return List.of(entry); }
            };
            return Files.createTempFile(directory, "penx-decrypted-", ".tmp", attribute);
        }
        throw new IOException("Temporary filesystem cannot enforce private attachment permissions");
    }
}
