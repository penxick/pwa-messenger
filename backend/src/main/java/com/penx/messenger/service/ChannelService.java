package com.penx.messenger.service;

import com.penx.messenger.entity.Chat;
import com.penx.messenger.entity.ChatMember;
import com.penx.messenger.entity.User;
import com.penx.messenger.enums.ChatMemberRole;
import com.penx.messenger.enums.ChatType;
import com.penx.messenger.exception.BadRequestException;
import com.penx.messenger.exception.MessageConflictException;
import org.springframework.dao.DuplicateKeyException;
import com.penx.messenger.repository.ChatMemberRepository;
import com.penx.messenger.repository.ChatRepository;
import com.penx.messenger.repository.UserRepository;
import jakarta.persistence.EntityManager;
import jakarta.persistence.LockModeType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.LocalDateTime;
import java.util.*;

@Service
public class ChannelService {
    public record Permissions(boolean canPost, boolean canManageMembers, boolean canDeleteMessages, boolean canPinMessages, boolean canEditGroup, boolean canInvite) {}
    public record Channel(long id,String name,String description,String avatarUrl,String visibility,String slug,boolean commentsEnabled,long subscriberCount,String myRole,Permissions myPermissions,boolean subscribed) {}
    public record SearchResult(long id,String name,String slug,String avatarUrl,boolean subscribed) {}
    public record Subscriber(long id,String username,String publicId,String role,Permissions permissions) {}
    public record Invitation(long id,String name,String avatarUrl,long subscriberCount,boolean joined) {}
    public record Comment(long id,long postId,long senderId,String senderName,String text,Long replyToId,LocalDateTime createdAt,LocalDateTime editedAt) {}
    private final EntityManager em; private final ChatRepository chats; private final ChatMemberRepository members;
    private final UserRepository users; private final JdbcTemplate jdbc; private final ChatService chatService; private final PushNotificationService push;
    private final SecureRandom random = new SecureRandom();
    private final MessageRateLimiter limiter = new MessageRateLimiter();
    public ChannelService(EntityManager em,ChatRepository chats,ChatMemberRepository members,UserRepository users,JdbcTemplate jdbc,ChatService chatService,PushNotificationService push) {
        this.em=em; this.chats=chats; this.members=members; this.users=users; this.jdbc=jdbc; this.chatService=chatService; this.push=push;
    }
    private static String name(String s) { if(s==null||s.isBlank()||s.trim().length()>100) throw new BadRequestException("Укажите название до 100 символов"); return s.trim(); }
    private static String description(String s) { if(s!=null&&s.length()>500) throw new BadRequestException("Описание слишком длинное"); return s==null?"":s.trim(); }
    private static String avatar(String s) { if(s==null||s.isBlank())return null; if(s.length()>300000||!s.matches("^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$"))throw new BadRequestException("Некорректная аватарка"); try { Base64.getDecoder().decode(s.substring(s.indexOf(',')+1)); } catch(IllegalArgumentException e){throw new BadRequestException("Некорректная аватарка");} return s; }
    private static String slug(String s) { if(s==null||!s.matches("[A-Za-z][A-Za-z0-9_]{4,31}")) throw new BadRequestException("Адрес канала должен содержать 5–32 латинских символа, цифры или подчёркивания"); return s.toLowerCase(Locale.ROOT); }
    private static String visibility(String s) { if(!"PUBLIC".equals(s)&&!"PRIVATE".equals(s)) throw new BadRequestException("Выберите тип канала"); return s; }
    private static void page(int l,int o) { if(l<1||l>100||o<0) throw new BadRequestException("Некорректная страница"); }
    private static String hash(String s) { try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(s.getBytes(StandardCharsets.UTF_8))); } catch(Exception e){throw new IllegalStateException(e);} }
    public static String avatarUrl(Chat c) { return c.getGroupAvatar()==null?null:"/api/channels/"+c.getId()+"/avatar?v="+hash(c.getGroupAvatar()); }
    public static Permissions permissions(ChatMember m) { if(m==null)return null; boolean owner=m.getRole()==ChatMemberRole.OWNER; boolean admin=m.getRole()==ChatMemberRole.ADMIN; return new Permissions(owner||(admin&&m.isCanPost()),owner||(admin&&m.isCanManageMembers()),owner||(admin&&m.isCanDeleteMessages()),owner||(admin&&m.isCanPinMessages()),owner||(admin&&m.isCanEditGroup()),owner||(admin&&m.isCanInvite())); }
    public static void requirePost(Chat c,ChatMember m) { if(c.getType()==ChatType.CHANNEL && !permissions(m).canPost()) throw new AccessDeniedException("Публиковать могут только администраторы канала"); }
    private Chat channel(long id,boolean lock) { Chat c=lock?em.find(Chat.class,id,LockModeType.PESSIMISTIC_WRITE):em.find(Chat.class,id); if(c==null||c.getType()!=ChatType.CHANNEL)throw new BadRequestException("Канал не найден"); return c; }
    private ChatMember member(long id,long user) { return members.findByChatIdAndUserId(id,user).orElseThrow(()->new AccessDeniedException("Нет доступа к каналу")); }
    private static void owner(ChatMember m) { if(m.getRole()!=ChatMemberRole.OWNER) throw new AccessDeniedException("Только владелец"); }
    private static void permitted(ChatMember m,boolean allowed) { if(!allowed) throw new AccessDeniedException("Недостаточно прав"); }
    private boolean banned(long id,long user) { return Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM channel_bans WHERE chat_id=? AND user_id=?)",Boolean.class,id,user)); }
    private void add(Chat c,long id,ChatMemberRole role) { User u=users.findById(id).orElseThrow(()->new BadRequestException("Пользователь не найден")); members.save(new ChatMember(null,c,u,role,null)); }
    private int updateChannelSlug(String sql, Object... args) {
        try { return jdbc.update(sql,args); }
        catch (DuplicateKeyException ex) { throw new MessageConflictException("Адрес канала занят"); }
    }
    private Channel dto(Chat c,long actor,boolean allowPublic) {
        var metadata=jdbc.query("SELECT visibility,slug,comments_enabled FROM channels WHERE chat_id=?",(r,n)->new Object[]{r.getString(1),r.getString(2),r.getBoolean(3)},c.getId());
        if(metadata.isEmpty()) throw new BadRequestException("Канал не найден");
        var info=metadata.getFirst(); ChatMember m=members.findByChatIdAndUserId(c.getId(),actor).orElse(null);
        if(banned(c.getId(),actor)||m==null&&(!allowPublic||!"PUBLIC".equals(info[0]))) throw new AccessDeniedException("Нет доступа к каналу");
        return new Channel(c.getId(),c.getGroupName(),c.getGroupDescription(),avatarUrl(c),(String)info[0],(String)info[1],(Boolean)info[2],members.countByChatId(c.getId()),m==null?null:m.getRole().name(),permissions(m),m!=null);
    }
    @Transactional public Channel create(long actor,String n,String d,String image,String v,String address) {
        limiter.acquire(actor); String validName=name(n), validDescription=description(d),validAvatar=avatar(image),kind=visibility(v); String canonical="PUBLIC".equals(kind)?slug(address):null;
        User u=em.find(User.class,actor,LockModeType.PESSIMISTIC_WRITE); if(u==null)throw new AccessDeniedException("Нет доступа");
        Long count=jdbc.queryForObject("SELECT count(*) FROM channels WHERE owner_id=?",Long.class,actor); if(count!=null&&count>=5)throw new BadRequestException("Можно владеть не более чем пятью каналами");
        if(canonical!=null&&Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM channels WHERE slug=?)",Boolean.class,canonical)))throw new MessageConflictException("Адрес канала занят");
        Chat c=new Chat();c.setType(ChatType.CHANNEL);c.setGroupName(validName);c.setGroupDescription(validDescription);c.setGroupAvatar(validAvatar);chats.saveAndFlush(c);
        updateChannelSlug("INSERT INTO channels(chat_id,owner_id,visibility,slug) VALUES (?,?,?,?)",c.getId(),actor,kind,canonical); add(c,actor,ChatMemberRole.OWNER);members.flush();return dto(c,actor,false);
    }
    @Transactional(readOnly=true) public Channel info(long actor,long id) {return dto(channel(id,false),actor,true);}
    @Transactional(readOnly=true) public Channel bySlug(long actor,String value) {String canonical=slug(value);var ids=jdbc.query("SELECT chat_id FROM channels WHERE visibility='PUBLIC' AND slug=?",(r,n)->r.getLong(1),canonical);if(ids.isEmpty())throw new BadRequestException("Канал не найден");return dto(channel(ids.getFirst(),false),actor,true);}
    @Transactional(readOnly=true) public List<SearchResult> search(long actor,String query,int limit,int offset) {page(limit,offset);String q=query==null?"":query.trim().toLowerCase(Locale.ROOT);if(q.length()>100)throw new BadRequestException("Слишком длинный поиск");return jdbc.query("SELECT c.id,c.group_name,n.slug,c.group_avatar,EXISTS(SELECT 1 FROM chat_members m WHERE m.chat_id=c.id AND m.user_id=?) FROM channels n JOIN chats c ON c.id=n.chat_id WHERE n.visibility='PUBLIC' AND NOT EXISTS(SELECT 1 FROM channel_bans b WHERE b.chat_id=c.id AND b.user_id=?) AND (position(? in lower(c.group_name))>0 OR position(? in n.slug)>0) ORDER BY n.slug LIMIT ? OFFSET ?",(r,n)->{Chat c=new Chat();c.setId(r.getLong(1));c.setGroupAvatar(r.getString(4));return new SearchResult(c.getId(),r.getString(2),r.getString(3),avatarUrl(c),r.getBoolean(5));},actor,actor,q,q,limit,offset);}
    @Transactional public Channel update(long actor,long id,String n,String d,String image,String kind,String address,Boolean comments) {Chat c=channel(id,true);ChatMember m=member(id,actor);permitted(m,permissions(m).canEditGroup());if(n!=null)c.setGroupName(name(n));if(d!=null)c.setGroupDescription(description(d));if(image!=null)c.setGroupAvatar(avatar(image));if(kind!=null){owner(m);String v=visibility(kind);String canonical="PUBLIC".equals(v)?slug(address):null;updateChannelSlug("UPDATE channels SET visibility=?,slug=? WHERE chat_id=?",v,canonical,id);}else if(address!=null){owner(m);updateChannelSlug("UPDATE channels SET slug=? WHERE chat_id=? AND visibility='PUBLIC'",slug(address),id);}if(comments!=null)jdbc.update("UPDATE channels SET comments_enabled=? WHERE chat_id=?",comments,id);return dto(c,actor,false);}
    @Transactional public void delete(long actor,long id) {channel(id,true);owner(member(id,actor));chatService.deleteChat(id,actor,true);}
    @Transactional public Channel subscribe(long actor,long id) {limiter.acquire(actor);Chat c=channel(id,true);if(banned(id,actor))throw new AccessDeniedException("Нет доступа к каналу");String v=jdbc.queryForObject("SELECT visibility FROM channels WHERE chat_id=?",String.class,id);if(!"PUBLIC".equals(v))throw new AccessDeniedException("Для вступления требуется приглашение");if(members.findByChatIdAndUserId(id,actor).isEmpty()){add(c,actor,ChatMemberRole.MEMBER);members.flush();}return dto(c,actor,false);}
    @Transactional public void unsubscribe(long actor,long id) {channel(id,true);ChatMember m=member(id,actor);if(m.getRole()==ChatMemberRole.OWNER)throw new BadRequestException("Владелец не может отписаться");members.delete(m);members.flush();}
    @Transactional(readOnly=true) public List<Subscriber> subscribers(long actor,long id,int limit,int offset,boolean bans) {channel(id,false);ChatMember m=member(id,actor);if(bans)permitted(m,permissions(m).canManageMembers());page(limit,offset);String sql=bans?"SELECT u.id,u.username,u.public_id,NULL,false,false,false,false,false,false FROM channel_bans b JOIN users u ON u.id=b.user_id WHERE b.chat_id=? ORDER BY u.id LIMIT ? OFFSET ?":"SELECT u.id,u.username,u.public_id,m.role,m.can_post,m.can_manage_members,m.can_delete_messages,m.can_pin_messages,m.can_edit_group,m.can_invite FROM chat_members m JOIN users u ON u.id=m.user_id WHERE m.chat_id=? ORDER BY m.id LIMIT ? OFFSET ?";return jdbc.query(sql,(r,n)->{String role=r.getString(4);boolean o="OWNER".equals(role),a="ADMIN".equals(role);return new Subscriber(r.getLong(1),r.getString(2),r.getString(3),role,new Permissions(o||a&&r.getBoolean(5),o||a&&r.getBoolean(6),o||a&&r.getBoolean(7),o||a&&r.getBoolean(8),o||a&&r.getBoolean(9),o||a&&r.getBoolean(10)));},id,limit,offset);}
    @Transactional public void role(long actor,long id,long target,String role,Boolean post,Boolean manage,Boolean delete,Boolean pin,Boolean edit,Boolean invite) {channel(id,true);owner(member(id,actor));ChatMember t=member(id,target);if(t.getRole()==ChatMemberRole.OWNER||(role == null || !Set.of("MEMBER","ADMIN").contains(role)))throw new BadRequestException("Некорректная роль");boolean enable="ADMIN".equals(role),newAdmin=enable&&t.getRole()!=ChatMemberRole.ADMIN;t.setRole(ChatMemberRole.valueOf(role));t.setCanPost(enable&&(post!=null?post:newAdmin||t.isCanPost()));t.setCanManageMembers(enable&&(manage!=null?manage:newAdmin||t.isCanManageMembers()));t.setCanDeleteMessages(enable&&(delete!=null?delete:newAdmin||t.isCanDeleteMessages()));t.setCanPinMessages(enable&&(pin!=null?pin:newAdmin||t.isCanPinMessages()));t.setCanEditGroup(enable&&(edit!=null?edit:newAdmin||t.isCanEditGroup()));t.setCanInvite(enable&&(invite!=null?invite:newAdmin||t.isCanInvite()));}
    @Transactional public void ban(long actor,long id,long target) {channel(id,true);ChatMember a=member(id,actor);permitted(a,permissions(a).canManageMembers());ChatMember targetMember=member(id,target);if(targetMember.getRole()==ChatMemberRole.OWNER||targetMember.getRole()==ChatMemberRole.ADMIN&&a.getRole()!=ChatMemberRole.OWNER)throw new AccessDeniedException("Недостаточно прав");jdbc.update("INSERT INTO channel_bans(chat_id,user_id) VALUES (?,?) ON CONFLICT DO NOTHING",id,target);members.delete(targetMember);members.flush();}
    @Transactional public void unban(long actor,long id,long target) {channel(id,true);ChatMember a=member(id,actor);permitted(a,permissions(a).canManageMembers());jdbc.update("DELETE FROM channel_bans WHERE chat_id=? AND user_id=?",id,target);}
    @Transactional public String rotate(long actor,long id) {channel(id,true);ChatMember m=member(id,actor);permitted(m,permissions(m).canInvite());limiter.acquire(actor);byte[] bytes=new byte[32];random.nextBytes(bytes);String token=Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);jdbc.update("DELETE FROM channel_invites WHERE chat_id=?",id);jdbc.update("INSERT INTO channel_invites(chat_id,token_hash) VALUES (?,?)",id,hash(token));return token;}
    private long inviteId(String token) {if(token==null||!token.matches("[A-Za-z0-9_-]{43}"))throw new BadRequestException("Приглашение недоступно");var ids=jdbc.query("SELECT chat_id FROM channel_invites WHERE token_hash=?",(r,n)->r.getLong(1),hash(token));if(ids.isEmpty())throw new BadRequestException("Приглашение недоступно");return ids.getFirst();}
    @Transactional(readOnly=true) public Invitation preview(Long actor,String token) {long id=inviteId(token);Chat c=channel(id,false);if(actor!=null&&banned(id,actor))throw new AccessDeniedException("Приглашение недоступно");return new Invitation(id,c.getGroupName(),c.getGroupAvatar()==null?null:"/api/channel-invites/"+token+"/avatar",members.countByChatId(id),actor!=null&&members.findByChatIdAndUserId(id,actor).isPresent());}
    @Transactional public Channel join(long actor,String token) {limiter.acquire(actor);long id=inviteId(token);Chat c=channel(id,true);if(inviteId(token)!=id||banned(id,actor))throw new AccessDeniedException("Приглашение недоступно");if(members.findByChatIdAndUserId(id,actor).isEmpty()){add(c,actor,ChatMemberRole.MEMBER);members.flush();}return dto(c,actor,false);}
    @Transactional(readOnly=true) public String avatar(long actor,long id) {Chat c=channel(id,false);dto(c,actor,true);return c.getGroupAvatar();}
    @Transactional(readOnly=true) public String inviteAvatar(Long actor,String token) {return channel(preview(actor,token).id(),false).getGroupAvatar();}
    private void post(long channel,long id) {if(!Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM messages WHERE id=? AND chat_id=? AND deleted_at IS NULL)",Boolean.class,id,channel)))throw new BadRequestException("Публикация недоступна");}
    private void commentAccess(long actor,long id,long post,boolean lock) {channel(id,lock);member(id,actor);if(banned(id,actor))throw new AccessDeniedException("Нет доступа");post(id,post);if(!Boolean.TRUE.equals(jdbc.queryForObject("SELECT comments_enabled FROM channels WHERE chat_id=?",Boolean.class,id)))throw new AccessDeniedException("Комментарии отключены");}
    private static String commentText(String text) {if(text==null||text.isBlank()||text.length()>4000)throw new BadRequestException("Введите комментарий до 4000 символов");return text.trim();}
    @Transactional(readOnly=true) public List<Comment> comments(long actor,long id,long post,int limit,int offset) {page(limit,offset);commentAccess(actor,id,post,false);return jdbc.query("SELECT c.id,c.post_id,c.sender_id,u.username,CASE WHEN c.deleted_at IS NULL THEN c.text ELSE '' END,c.reply_to_id,c.created_at,c.edited_at FROM channel_comments c JOIN users u ON u.id=c.sender_id WHERE c.chat_id=? AND c.post_id=? AND c.deleted_at IS NULL ORDER BY c.id DESC LIMIT ? OFFSET ?",(r,n)->new Comment(r.getLong(1),r.getLong(2),r.getLong(3),r.getString(4),r.getString(5),(Long)r.getObject(6),r.getTimestamp(7).toLocalDateTime(),r.getTimestamp(8)==null?null:r.getTimestamp(8).toLocalDateTime()),id,post,limit,offset);}
    @Transactional public Comment createComment(long actor,long id,long post,String text,Long reply) {limiter.acquire(actor);String clean=commentText(text);commentAccess(actor,id,post,true);Long recipient=null;if(reply!=null){var recipients=jdbc.query("SELECT sender_id FROM channel_comments WHERE id=? AND chat_id=? AND post_id=? AND deleted_at IS NULL",(r,n)->r.getLong(1),reply,id,post);if(recipients.isEmpty())throw new BadRequestException("Комментарий недоступен");recipient=recipients.getFirst();}var key=new GeneratedKeyHolder();jdbc.update(c->{var ps=c.prepareStatement("INSERT INTO channel_comments(chat_id,post_id,sender_id,text,reply_to_id) VALUES (?,?,?,?,?)",new String[]{"id"});ps.setLong(1,id);ps.setLong(2,post);ps.setLong(3,actor);ps.setString(4,clean);if(reply==null)ps.setNull(5,java.sql.Types.BIGINT);else ps.setLong(5,reply);return ps;},key);long commentId=Objects.requireNonNull(key.getKey()).longValue();if(recipient!=null){long target=recipient;TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization(){@Override public void afterCommit(){push.notifyCommentReply(id,actor,target);}});}return comments(actor,id,post,100,0).stream().filter(c->c.id()==commentId).findFirst().orElseGet(()->jdbc.queryForObject("SELECT c.id,c.post_id,c.sender_id,u.username,c.text,c.reply_to_id,c.created_at,c.edited_at FROM channel_comments c JOIN users u ON u.id=c.sender_id WHERE c.id=?",(r,n)->new Comment(r.getLong(1),r.getLong(2),r.getLong(3),r.getString(4),r.getString(5),(Long)r.getObject(6),r.getTimestamp(7).toLocalDateTime(),null),commentId));}
    @Transactional public void editComment(long actor,long id,long post,long comment,String text) {String clean=commentText(text);commentAccess(actor,id,post,true);int count=jdbc.update("UPDATE channel_comments SET text=?,edited_at=CURRENT_TIMESTAMP WHERE id=? AND chat_id=? AND post_id=? AND sender_id=? AND deleted_at IS NULL",clean,comment,id,post,actor);if(count!=1)throw new AccessDeniedException("Нельзя изменить комментарий");}
    @Transactional public void deleteComment(long actor,long id,long post,long comment) {commentAccess(actor,id,post,true);ChatMember m=member(id,actor);int count=jdbc.update("UPDATE channel_comments SET text='',deleted_at=CURRENT_TIMESTAMP WHERE id=? AND chat_id=? AND post_id=? AND deleted_at IS NULL AND (sender_id=? OR ?)",comment,id,post,actor,permissions(m).canDeleteMessages());if(count!=1)throw new AccessDeniedException("Нельзя удалить комментарий");}
    @Transactional public void viewPost(long actor,long id,long post) {channel(id,true);member(id,actor);post(id,post);jdbc.update("INSERT INTO channel_post_views(post_id,user_id) VALUES (?,?) ON CONFLICT DO NOTHING",post,actor);}
}
