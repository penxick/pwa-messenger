package com.penx.messenger.service;

import com.penx.messenger.entity.Chat;
import com.penx.messenger.entity.ChatMember;
import com.penx.messenger.enums.ChatMemberRole;
import com.penx.messenger.enums.ChatType;
import com.penx.messenger.exception.BadRequestException;
import com.penx.messenger.repository.ChatMemberRepository;
import com.penx.messenger.repository.ChatRepository;
import com.penx.messenger.repository.UserRepository;
import jakarta.persistence.EntityManager;
import jakarta.persistence.LockModeType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.*;

@Service
public class GroupService {
    public record Permissions(boolean canManageMembers,boolean canDeleteMessages,boolean canPinMessages,boolean canEditGroup,boolean canInvite,boolean canPost) {}
    public record Group(long id,String name,String description,String avatarUrl,long memberCount,String myRole,Permissions myPermissions) {}
    public record Member(long id,String username,String publicId,String role,Permissions permissions) {}
    public record Invitation(long id,String name,String avatarUrl,long memberCount,boolean joined) {}
    private final EntityManager em; private final ChatRepository chats; private final ChatMemberRepository members;
    private final UserRepository users; private final StoryAudience audience; private final JdbcTemplate jdbc;
    private final ChatService chatService; private final MessageRateLimiter invitations = new MessageRateLimiter();
    private final SecureRandom random = new SecureRandom();
    public GroupService(EntityManager em,ChatRepository chats,ChatMemberRepository members,UserRepository users,StoryAudience audience,JdbcTemplate jdbc,ChatService chatService) {
        this.em=em;this.chats=chats;this.members=members;this.users=users;this.audience=audience;this.jdbc=jdbc;this.chatService=chatService;
    }
    private Chat group(long id,boolean lock) {
        Chat c=lock?em.find(Chat.class,id,LockModeType.PESSIMISTIC_WRITE):em.find(Chat.class,id);
        if(c==null||c.getType()!=ChatType.GROUP) throw new BadRequestException("Беседа не найдена"); return c;
    }
    private ChatMember member(long group,long user) { return members.findByChatIdAndUserId(group,user).orElseThrow(()->new AccessDeniedException("Нет доступа к беседе")); }
    private static void permission(ChatMember m,boolean allowed) { if(m.getRole()!=ChatMemberRole.OWNER && (m.getRole()!=ChatMemberRole.ADMIN || !allowed)) throw new AccessDeniedException("Недостаточно прав"); }
    public static Permissions permissions(ChatMember m) { boolean o=m.getRole()==ChatMemberRole.OWNER; return new Permissions(o||m.isCanManageMembers(),o||m.isCanDeleteMessages(),o||m.isCanPinMessages(),o||m.isCanEditGroup(),o||m.isCanInvite(),o||(m.getRole()==ChatMemberRole.ADMIN&&m.isCanPost())); }
    private static void owner(ChatMember m) { if(m.getRole()!=ChatMemberRole.OWNER) throw new AccessDeniedException("Только владелец"); }
    private static String name(String value) { if(value==null||value.isBlank()||value.trim().length()>100) throw new BadRequestException("Укажите название до 100 символов"); return value.trim(); }
    private static String description(String value) { if(value!=null&&value.length()>500) throw new BadRequestException("Описание слишком длинное"); return value==null?"":value.trim(); }
    private static String avatar(String value) {
        if(value==null||value.isBlank()) return null;
        if(value.length()>300000||!value.matches("^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$")) throw new BadRequestException("Некорректная аватарка");
        try { Base64.getDecoder().decode(value.substring(value.indexOf(',')+1)); } catch(IllegalArgumentException e) { throw new BadRequestException("Некорректная аватарка"); }
        return value;
    }
    public static String avatarUrl(Chat c) { return c.getGroupAvatar()==null?null:"/api/groups/"+c.getId()+"/avatar?v="+hash(c.getGroupAvatar()); }
    private Group dto(Chat c,long user) { ChatMember m=member(c.getId(),user); return new Group(c.getId(),c.getGroupName(),c.getGroupDescription(),avatarUrl(c),members.countByChatId(c.getId()),m.getRole().name(),permissions(m)); }
    private void add(Chat c,long id,ChatMemberRole role) { var u=users.findById(id).orElseThrow(()->new BadRequestException("Пользователь не найден")); members.save(new ChatMember(null,c,u,role,null)); }
    @Transactional public Group create(long actor,String n,String d,String image,List<Long> ids) {
        invitations.acquire(actor); String validName=name(n), validDescription=description(d), validAvatar=avatar(image);
        if(ids==null||ids.isEmpty()||ids.size()>100||ids.stream().anyMatch(Objects::isNull)) throw new BadRequestException("Выберите участников");
        var unique=new LinkedHashSet<>(ids); unique.remove(actor); if(unique.isEmpty()) throw new BadRequestException("Выберите участников");
        for(long id:unique) if(!audience.canView(actor,id)) throw new AccessDeniedException("Можно добавить только пользователей, с которыми была взаимная переписка");
        Chat c=new Chat(); c.setType(ChatType.GROUP); c.setGroupName(validName); c.setGroupDescription(validDescription); c.setGroupAvatar(validAvatar); chats.saveAndFlush(c);
        add(c,actor,ChatMemberRole.OWNER); for(long id:unique) add(c,id,ChatMemberRole.MEMBER); members.flush(); return dto(c,actor);
    }
    @Transactional(readOnly=true) public Group info(long actor,long id) { return dto(group(id,false),actor); }
    @Transactional public Group update(long actor,long id,String n,String d,String image) { Chat c=group(id,true); ChatMember a=member(id,actor); permission(a,a.isCanEditGroup()); if(n!=null)c.setGroupName(name(n)); if(d!=null)c.setGroupDescription(description(d)); if(image!=null)c.setGroupAvatar(avatar(image)); return dto(c,actor); }
    @Transactional public void delete(long actor,long id) { group(id,true); owner(member(id,actor)); chatService.deleteChat(id,actor,true); }
    @Transactional(readOnly=true) public List<Member> listMembers(long actor,long id,int limit,int offset) {
        group(id,false); member(id,actor); page(limit,offset);
        return jdbc.query("SELECT u.id,u.username,u.public_id,m.role,m.can_manage_members,m.can_delete_messages,m.can_pin_messages,m.can_edit_group,m.can_invite FROM chat_members m JOIN users u ON u.id=m.user_id WHERE m.chat_id=? ORDER BY m.id LIMIT ? OFFSET ?",(r,n)->{ boolean o="OWNER".equals(r.getString(4)); return new Member(r.getLong(1),r.getString(2),r.getString(3),r.getString(4),new Permissions(o||r.getBoolean(5),o||r.getBoolean(6),o||r.getBoolean(7),o||r.getBoolean(8),o||r.getBoolean(9),false)); },id,limit,offset);
    }
    @Transactional(readOnly=true) public List<Member> candidates(long actor,int limit,int offset) {
        page(limit,offset); return jdbc.query("SELECT u.id,u.username,u.public_id FROM users u JOIN story_contact_pairs p ON u.id=CASE WHEN p.user_low=? THEN p.user_high ELSE p.user_low END WHERE (p.user_low=? OR p.user_high=?) ORDER BY u.username,u.id LIMIT ? OFFSET ?",(r,n)->new Member(r.getLong(1),r.getString(2),r.getString(3),null,null),actor,actor,actor,limit,offset);
    }
    private static void page(int limit,int offset) { if(limit<1||limit>100||offset<0)throw new BadRequestException("Некорректная страница"); }
    @Transactional public void role(long actor,long id,long target,String role,Boolean manage,Boolean delete,Boolean pin,Boolean edit,Boolean invite) { group(id,true); owner(member(id,actor)); ChatMember t=member(id,target); if(t.getRole()==ChatMemberRole.OWNER)throw new BadRequestException("Нельзя изменить владельца"); if(!"ADMIN".equals(role)&&!"MEMBER".equals(role))throw new BadRequestException("Неизвестная роль"); boolean enabled="ADMIN".equals(role); boolean promoted=enabled && t.getRole()!=ChatMemberRole.ADMIN; t.setRole(ChatMemberRole.valueOf(role)); t.setCanManageMembers(enabled&&(manage!=null?manage:promoted||t.isCanManageMembers())); t.setCanDeleteMessages(enabled&&(delete!=null?delete:promoted||t.isCanDeleteMessages())); t.setCanPinMessages(enabled&&(pin!=null?pin:promoted||t.isCanPinMessages())); t.setCanEditGroup(enabled&&(edit!=null?edit:promoted||t.isCanEditGroup())); t.setCanInvite(enabled&&(invite!=null?invite:promoted||t.isCanInvite())); }
    @Transactional public void remove(long actor,long id,long target,boolean ban) { group(id,true); ChatMember a=member(id,actor),t=member(id,target); if(actor==target) { if(a.getRole()==ChatMemberRole.OWNER)throw new BadRequestException("Владелец не может выйти"); if(ban)throw new BadRequestException("Недопустимая операция"); }
        else { permission(a,a.isCanManageMembers()); if(t.getRole()==ChatMemberRole.OWNER||(t.getRole()==ChatMemberRole.ADMIN&&a.getRole()!=ChatMemberRole.OWNER)) throw new AccessDeniedException("Недостаточно прав"); }
        // An administrator removing somebody also revokes their ability to rejoin
        // through any existing invitation until an administrator unblocks them.
        if(ban || actor!=target) jdbc.update("INSERT INTO group_bans(chat_id,user_id) VALUES (?,?) ON CONFLICT DO NOTHING",id,target); members.delete(t); members.flush(); }
    @Transactional public void unban(long actor,long id,long target) { group(id,true); ChatMember a=member(id,actor); permission(a,a.isCanManageMembers()); jdbc.update("DELETE FROM group_bans WHERE chat_id=? AND user_id=?",id,target); }
    @Transactional(readOnly=true) public List<Member> bans(long actor,long id,int limit,int offset) { group(id,false); ChatMember a=member(id,actor); permission(a,a.isCanManageMembers()); page(limit,offset); return jdbc.query("SELECT u.id,u.username,u.public_id FROM group_bans b JOIN users u ON u.id=b.user_id WHERE b.chat_id=? ORDER BY u.id LIMIT ? OFFSET ?",(r,n)->new Member(r.getLong(1),r.getString(2),r.getString(3),null,null),id,limit,offset); }
    @Transactional public void addMembers(long actor,long id,List<Long> ids) { Chat c=group(id,true); ChatMember a=member(id,actor); permission(a,a.isCanManageMembers()); invitations.acquire(actor); if(ids==null||ids.isEmpty()||ids.size()>100||ids.stream().anyMatch(Objects::isNull))throw new BadRequestException("Выберите участников"); Set<Long> existing=new HashSet<>(); for(var m:members.findByChatIdAndUserIdIn(id,ids))existing.add(m.getUser().getId()); for(long target:new LinkedHashSet<>(ids)) { if(existing.contains(target))continue; if(!audience.canView(actor,target))throw new AccessDeniedException("Нет взаимной переписки"); if(Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM group_bans WHERE chat_id=? AND user_id=?)",Boolean.class,id,target)))throw new AccessDeniedException("Пользователь заблокирован"); add(c,target,ChatMemberRole.MEMBER); } }
    private static String hash(String token) { try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8))); } catch(Exception e){ throw new IllegalStateException(e); } }
    @Transactional public String rotate(long actor,long id) { group(id,true); ChatMember a=member(id,actor); permission(a,a.isCanInvite()); invitations.acquire(actor); byte[] bytes=new byte[32]; random.nextBytes(bytes); String token=Base64.getUrlEncoder().withoutPadding().encodeToString(bytes); jdbc.update("DELETE FROM group_invites WHERE chat_id=?",id); jdbc.update("INSERT INTO group_invites(chat_id,token_hash) VALUES (?,?)",id,hash(token)); return token; }
    private long inviteId(String token) { if(token==null||!token.matches("[A-Za-z0-9_-]{43}"))throw new BadRequestException("Приглашение недоступно"); var ids=jdbc.query("SELECT chat_id FROM group_invites WHERE token_hash=?",(r,n)->r.getLong(1),hash(token)); if(ids.isEmpty())throw new BadRequestException("Приглашение недоступно"); return ids.getFirst(); }
    @Transactional(readOnly=true) public Invitation preview(Long actor,String token) { long id=inviteId(token); Chat c=group(id,false); if(actor!=null&&Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM group_bans WHERE chat_id=? AND user_id=?)",Boolean.class,id,actor)))throw new AccessDeniedException("Приглашение недоступно"); boolean joined=actor!=null&&members.findByChatIdAndUserId(id,actor).isPresent(); return new Invitation(id,c.getGroupName(),c.getGroupAvatar()==null?null:"/api/group-invites/"+token+"/avatar",members.countByChatId(id),joined); }
    @Transactional(readOnly=true) public String inviteAvatar(Long actor,String token) { Invitation p=preview(actor,token); return group(p.id(),false).getGroupAvatar(); }
    @Transactional public Group join(long actor,String token) { invitations.acquire(actor); long id=inviteId(token); Chat c=group(id,true); if(inviteId(token)!=id)throw new BadRequestException("Приглашение недоступно"); if(Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS(SELECT 1 FROM group_bans WHERE chat_id=? AND user_id=?)",Boolean.class,id,actor)))throw new AccessDeniedException("Приглашение недоступно"); if(members.findByChatIdAndUserId(id,actor).isEmpty()) { add(c,actor,ChatMemberRole.MEMBER); members.flush(); } return dto(c,actor); }
    @Transactional(readOnly=true) public String avatar(long actor,long id) { Chat c=group(id,false); member(id,actor); return c.getGroupAvatar(); }
}
