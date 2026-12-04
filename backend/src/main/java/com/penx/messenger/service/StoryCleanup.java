package com.penx.messenger.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;
import java.io.IOException;

/** One bounded cleanup per instance, never deleting outside the story directory. */
@Component
@EnableScheduling
public class StoryCleanup {
    private static final Logger log = LoggerFactory.getLogger(StoryCleanup.class);
    private final JdbcTemplate jdbc;
    private final StoryStorage storage;
    public StoryCleanup(JdbcTemplate jdbc, StoryStorage storage) { this.jdbc=jdbc; this.storage=storage; }

    @Scheduled(fixedDelayString="${app.stories.cleanup-delay-ms:3600000}", initialDelayString="${app.stories.cleanup-delay-ms:3600000}")
    @Transactional
    public void cleanup() {
        var expired=jdbc.query("SELECT id,stored_name,thumbnail_name FROM stories WHERE deleted_at IS NOT NULL OR (expires_at<=CURRENT_TIMESTAMP AND NOT save_to_profile) ORDER BY expires_at LIMIT 100 FOR UPDATE SKIP LOCKED",
            (rs,n)->new Object[]{rs.getLong(1),rs.getString(2),rs.getString(3)});
        for (Object[] row : expired) {
            try {
                storage.delete((String)row[1]);
                storage.delete((String)row[2]);
                jdbc.update("DELETE FROM stories WHERE id=? AND (deleted_at IS NOT NULL OR (expires_at<=CURRENT_TIMESTAMP AND NOT save_to_profile))", row[0]);
            } catch (IOException | IllegalArgumentException ex) {
                log.warn("Could not clean an expired story; it will be retried");
            }
        }
    }
}
