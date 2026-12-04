package com.penx.messenger.service;

import com.penx.messenger.dto.SendMessageRequest;
import com.penx.messenger.exception.BadRequestException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.multipart.MultipartFile;
import java.io.*;
import java.sql.Statement;
import java.time.LocalDateTime;
import java.util.*;

@Service
public class StoryService {
    public record Story(long id, LocalDateTime createdAt, LocalDateTime expiresAt, String description,
                        String mediaType, boolean viewed, long viewCount) {}
    public record Author(long authorId, String authorName, String avatarUrl, List<Story> stories) {}
    public record Viewer(long id, String name, String avatarUrl, LocalDateTime viewedAt) {}
    private record Stored(long authorId, String name, String mime, String thumbnail) {}
    private final JdbcTemplate jdbc;
    private final StoryAudience audience;
    private final StoryStorage storage;
    private final ChatService chat;
    private final PrivacyService privacy;
    private final MessageRateLimiter publicationLimiter = new MessageRateLimiter();
    private final CompatibleMediaTranscoder compatibleMedia = new CompatibleMediaTranscoder();

    private static String acl(String alias, long viewer) {
        return "("+alias+".author_id="+viewer+" OR (EXISTS (SELECT 1 FROM story_contact_pairs p WHERE p.user_low=LEAST("+alias+".author_id,"+viewer+") AND p.user_high=GREATEST("+alias+".author_id,"+viewer+")) AND ("+alias+".visibility='ALL' OR EXISTS (SELECT 1 FROM story_audience_entries e WHERE e.story_id="+alias+".id AND e.user_id="+viewer+" AND e.kind='SELECTED')) AND NOT EXISTS (SELECT 1 FROM story_audience_entries e WHERE e.story_id="+alias+".id AND e.user_id="+viewer+" AND e.kind='EXCLUDED')))";
    }

    public StoryService(JdbcTemplate jdbc, StoryAudience audience, StoryStorage storage, ChatService chat, PrivacyService privacy) {
        this.jdbc = jdbc; this.audience = audience; this.storage = storage; this.chat = chat; this.privacy = privacy;
    }

    @Transactional(readOnly = true)
    public List<Author> list(long viewer,int limit,int offset) {
        if (limit < 1 || limit > 100 || offset < 0) throw new BadRequestException("Недопустимые параметры страницы");
        var rows = jdbc.query("""
            SELECT s.id,s.author_id,u.username,u.avatar_url,s.created_at,s.expires_at,s.description,s.media_type,
              EXISTS (SELECT 1 FROM story_views v WHERE v.story_id=s.id AND v.viewer_id=?) AS viewed,
              CASE WHEN s.author_id=? THEN (SELECT count(*) FROM story_views v WHERE v.story_id=s.id) ELSE 0 END AS views
            FROM stories s JOIN users u ON u.id=s.author_id
            WHERE s.deleted_at IS NULL AND s.expires_at > CURRENT_TIMESTAMP AND %s AND s.author_id IN (
              SELECT a.author_id FROM stories a WHERE a.deleted_at IS NULL AND a.expires_at>CURRENT_TIMESTAMP AND %s
              GROUP BY a.author_id ORDER BY CASE WHEN a.author_id=? THEN 0 ELSE 1 END, a.author_id LIMIT ? OFFSET ?)
            ORDER BY s.author_id,s.created_at,s.id
            """.formatted(acl("s",viewer),acl("a",viewer)), (rs, n) -> new Object[]{rs.getLong(2),rs.getString(3),rs.getString(4),new Story(rs.getLong(1),
              rs.getTimestamp(5).toLocalDateTime(),rs.getTimestamp(6).toLocalDateTime(),rs.getString(7),rs.getString(8),rs.getBoolean(9),rs.getLong(10))},viewer,viewer,viewer,limit,offset);
        Set<Long> visible = privacy.visibleOwners(viewer, rows.stream().map(row -> (Long)row[0]).distinct().toList(), PrivacyService.AVATAR);
        Map<Long,Author> grouped = new LinkedHashMap<>();
        for (Object[] row : rows) {
            long id=(Long)row[0];
            grouped.computeIfAbsent(id, k -> new Author(id,(String)row[1],visible.contains(id) ? AvatarRepresentation.compact(id,(String)row[2]) : null,new ArrayList<>())).stories().add((Story)row[3]);
        }
        return List.copyOf(grouped.values());
    }

    @Transactional
    public long create(long author, MultipartFile file, String description) throws IOException {
        return create(author,file,description,"ALL",null,null,false);
    }

    @Transactional
    public long create(long author, MultipartFile file, String description,String visibility,List<Long> selected,List<Long> excluded,boolean save) throws IOException {
        String text = description == null ? "" : description.trim();
        if (text.length() > 1000) throw new BadRequestException("Описание слишком длинное");
        if (!Set.of("ALL","SELECTED").contains(visibility)) throw new BadRequestException("Некорректная аудитория");
        Set<Long> selectedSet=selected==null?Set.of():new HashSet<>(selected), excludedSet=excluded==null?Set.of():new HashSet<>(excluded);
        if(selectedSet.size()>500 || excludedSet.size()>500 || selectedSet.stream().anyMatch(Objects::isNull) || excludedSet.stream().anyMatch(Objects::isNull) || (visibility.equals("SELECTED") && selectedSet.isEmpty())) throw new BadRequestException("Некорректный список аудитории");
        Set<Long> contacts=new HashSet<>(selectedSet); contacts.addAll(excludedSet);
        for(Long id:contacts) if(id==author || !audience.canView(author,id)) throw new BadRequestException("Пользователь недоступен");
        publicationLimiter.acquire(author);
        String mime = StoryMediaValidator.validate(file);
        byte[] thumbnail = StoryThumbnail.create(file,mime);
        String name = storage.store(file);
        String thumb;
        try { thumb=storage.store(thumbnail); } catch (IOException ex) { storage.delete(name); throw ex; }
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override public void afterCompletion(int status) {
                if (status != STATUS_COMMITTED) try { storage.delete(name); } catch (IOException ignored) { }
                if (status != STATUS_COMMITTED) try { storage.delete(thumb); } catch (IOException ignored) { }
            }
        });
        var now=LocalDateTime.now(); var key=new GeneratedKeyHolder();
        jdbc.update(conn -> {
            var ps=conn.prepareStatement("INSERT INTO stories(author_id,description,media_type,stored_name,created_at,expires_at,thumbnail_name) VALUES (?,?,?,?,?,?,?)",new String[]{"id"});
            ps.setLong(1,author); ps.setString(2,text); ps.setString(3,mime); ps.setString(4,name);
            ps.setObject(5,now); ps.setObject(6,now.plusHours(24)); ps.setString(7,thumb); return ps;
        }, key);
        long storyId=Objects.requireNonNull(key.getKey()).longValue();
        jdbc.update("UPDATE stories SET visibility=?,save_to_profile=? WHERE id=?",visibility,save,storyId);
        for(Long id:selectedSet) jdbc.update("INSERT INTO story_audience_entries(story_id,user_id,kind) VALUES (?,?,?)",storyId,id,"SELECTED");
        for(Long id:excludedSet) jdbc.update("INSERT INTO story_audience_entries(story_id,user_id,kind) VALUES (?,?,?)",storyId,id,"EXCLUDED");
        return storyId;
    }

    @Transactional(readOnly=true)
    public List<Story> profile(long viewer,long author,int limit,int offset) {
        if(limit<1||limit>100||offset<0) throw new BadRequestException("Недопустимые параметры страницы");
        return jdbc.query("SELECT s.id,s.created_at,s.expires_at,s.description,s.media_type,EXISTS(SELECT 1 FROM story_views v WHERE v.story_id=s.id AND v.viewer_id=?) AS viewed,CASE WHEN s.author_id=? THEN (SELECT count(*) FROM story_views v WHERE v.story_id=s.id) ELSE 0 END FROM stories s WHERE s.author_id=? AND s.deleted_at IS NULL AND s.save_to_profile AND "+acl("s",viewer)+" ORDER BY s.created_at DESC,s.id DESC LIMIT ? OFFSET ?",(rs,n)->new Story(rs.getLong(1),rs.getTimestamp(2).toLocalDateTime(),rs.getTimestamp(3).toLocalDateTime(),rs.getString(4),rs.getString(5),rs.getBoolean(6),rs.getLong(7)),viewer,viewer,author,limit,offset);
    }

    private Stored allowed(long id,long viewer) { return allowed(id, viewer, false); }

    private Stored allowed(long id,long viewer,boolean lock) {
        var rows=jdbc.query("SELECT s.author_id,s.stored_name,s.media_type,s.thumbnail_name FROM stories s WHERE s.id=? AND s.deleted_at IS NULL AND (s.expires_at>CURRENT_TIMESTAMP OR s.save_to_profile) AND "+acl("s",viewer) + (lock ? " FOR UPDATE" : ""),
            (rs,n)->new Stored(rs.getLong(1),rs.getString(2),rs.getString(3),rs.getString(4)),id);
        if (rows.isEmpty() || !audience.canView(rows.getFirst().authorId(),viewer)) throw new BadRequestException("История недоступна");
        return rows.getFirst();
    }

    public record Media(InputStream input,String type) {}
    @Transactional
    public Media media(long id,long viewer) throws IOException { var s=allowed(id,viewer,true); return new Media(storage.open(s.name()),s.mime()); }

    @Transactional
    public Media thumbnail(long id,long viewer) throws IOException { var s=allowed(id,viewer,true); return new Media(storage.open(s.thumbnail()),"image/jpeg"); }

    @Transactional
    public org.springframework.core.io.Resource compatible(long id,long viewer) {
        var s=allowed(id,viewer,true);
        if (!s.mime().startsWith("video/")) throw new BadRequestException("История не содержит видео");
        return compatibleMedia.convert(() -> {
            try { return new org.springframework.core.io.InputStreamResource(storage.open(s.name())); }
            catch (IOException ex) { throw new UncheckedIOException(ex); }
        }, true, StoryMediaValidator.MAX_BYTES);
    }

    @Transactional
    public void view(long id,long viewer) {
        Stored s=allowed(id,viewer,true); if (s.authorId()==viewer) return;
        jdbc.update("INSERT INTO story_views(story_id,viewer_id,viewed_at) VALUES (?,?,CURRENT_TIMESTAMP) ON CONFLICT (story_id,viewer_id) DO NOTHING",id,viewer);
    }

    @Transactional(readOnly=true)
    public List<Viewer> viewers(long id,long author,int limit,int offset) {
        Stored s=allowed(id,author); if (s.authorId()!=author) throw new BadRequestException("Нет доступа к просмотрам");
        if (limit < 1 || limit > 100 || offset < 0) throw new BadRequestException("Недопустимые параметры страницы");
        var result=jdbc.query("SELECT u.id,u.username,u.avatar_url,v.viewed_at FROM story_views v JOIN users u ON u.id=v.viewer_id WHERE v.story_id=? ORDER BY v.viewed_at DESC,v.viewer_id DESC LIMIT ? OFFSET ?",
            (rs,n)->new Viewer(rs.getLong(1),rs.getString(2),rs.getString(3),rs.getTimestamp(4).toLocalDateTime()),id,limit,offset);
        Set<Long> visible=privacy.visibleOwners(author,result.stream().map(Viewer::id).toList(),PrivacyService.AVATAR);
        return result.stream().map(v -> new Viewer(v.id(),v.name(),visible.contains(v.id()) ? AvatarRepresentation.compact(v.id(),v.avatarUrl()) : null,v.viewedAt())).toList();
    }

    @Transactional
    public void delete(long id,long author) {
        Stored s=allowed(id,author); if (s.authorId()!=author) throw new BadRequestException("Нет доступа к удалению");
        // Revoke immediately and retain the row until scheduled file cleanup succeeds.
        jdbc.update("UPDATE stories SET deleted_at=CURRENT_TIMESTAMP WHERE id=? AND author_id=?",id,author);
    }

    @Transactional
    public void reply(long id,long viewer,String text) {
        Stored s=allowed(id,viewer);
        if (text == null || text.isBlank() || text.length()>4000) throw new BadRequestException("Введите ответ");
        var request = new com.penx.messenger.dto.OpenPrivateChatRequest();
        request.setCurrentUserId(viewer);
        request.setTargetUserId(s.authorId());
        long chatId=audience.privateChat(s.authorId(),viewer).orElseGet(() -> chat.openPrivateChat(request).getId());
        chat.sendStoryReply(new SendMessageRequest(chatId,viewer,text.trim()), id);
    }

    public record Reference(long storyId, boolean available, Long authorId, String authorName, String mediaType, String description) {}
    @Transactional(readOnly=true)
    public Reference reference(long id,long viewer) {
        var rows=jdbc.query("SELECT u.id,u.username,s.media_type,s.description FROM stories s JOIN users u ON u.id=s.author_id WHERE s.id=? AND s.deleted_at IS NULL AND (s.expires_at>CURRENT_TIMESTAMP OR s.save_to_profile) AND "+acl("s",viewer),
                (rs,n)->new Reference(id,true,rs.getLong(1),rs.getString(2),rs.getString(3),rs.getString(4)),id);
        return rows.isEmpty()?new Reference(id,false,null,null,null,null):rows.getFirst();
    }
}
