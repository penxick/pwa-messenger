package com.penx.messenger.controller;

import com.penx.messenger.service.CurrentUser;
import com.penx.messenger.service.GroupService;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;
import java.util.*;

@RestController
public class GroupController {
    private final GroupService groups; private final CurrentUser user;
    public GroupController(GroupService groups,CurrentUser user) { this.groups=groups;this.user=user; }
    public record Edit(String name,String description,String avatarUrl,List<Long> memberIds) {}
    public record Role(String role,Boolean canManageMembers,Boolean canDeleteMessages,Boolean canPinMessages,Boolean canEditGroup,Boolean canInvite) {}
    public record AddMembers(List<Long> memberIds) {}
    @GetMapping("/api/groups/candidates") public List<GroupService.Member> candidates(@RequestParam(defaultValue="50") int limit,@RequestParam(defaultValue="0") int offset) { return groups.candidates(user.id(),limit,offset); }
    @PostMapping("/api/groups") public GroupService.Group create(@RequestBody Edit r) { return groups.create(user.id(),r.name(),r.description(),r.avatarUrl(),r.memberIds()); }
    @GetMapping("/api/groups/{id}") public GroupService.Group info(@PathVariable long id) { return groups.info(user.id(),id); }
    @PatchMapping("/api/groups/{id}") public GroupService.Group update(@PathVariable long id,@RequestBody Edit r) { return groups.update(user.id(),id,r.name(),r.description(),r.avatarUrl()); }
    @DeleteMapping("/api/groups/{id}") public ResponseEntity<Void> delete(@PathVariable long id) { groups.delete(user.id(),id); return ResponseEntity.noContent().build(); }
    @GetMapping("/api/groups/{id}/members") public List<GroupService.Member> members(@PathVariable long id,@RequestParam(defaultValue="50") int limit,@RequestParam(defaultValue="0") int offset) { return groups.listMembers(user.id(),id,limit,offset); }
    @PostMapping("/api/groups/{id}/members") public ResponseEntity<Void> add(@PathVariable long id,@RequestBody AddMembers r) { groups.addMembers(user.id(),id,r.memberIds()); return ResponseEntity.noContent().build(); }
    @PatchMapping("/api/groups/{id}/members/{target}") public ResponseEntity<Void> role(@PathVariable long id,@PathVariable long target,@RequestBody Role r) { groups.role(user.id(),id,target,r.role(),r.canManageMembers(),r.canDeleteMessages(),r.canPinMessages(),r.canEditGroup(),r.canInvite()); return ResponseEntity.noContent().build(); }
    @DeleteMapping("/api/groups/{id}/members/me") public ResponseEntity<Void> leave(@PathVariable long id) { groups.remove(user.id(),id,user.id(),false); return ResponseEntity.noContent().build(); }
    @DeleteMapping("/api/groups/{id}/members/{target}") public ResponseEntity<Void> remove(@PathVariable long id,@PathVariable long target,@RequestParam(defaultValue="false") boolean ban) { groups.remove(user.id(),id,target,ban); return ResponseEntity.noContent().build(); }
    @GetMapping("/api/groups/{id}/bans") public List<GroupService.Member> bans(@PathVariable long id,@RequestParam(defaultValue="50") int limit,@RequestParam(defaultValue="0") int offset) { return groups.bans(user.id(),id,limit,offset); }
    @DeleteMapping("/api/groups/{id}/bans/{target}") public ResponseEntity<Void> unban(@PathVariable long id,@PathVariable long target) { groups.unban(user.id(),id,target); return ResponseEntity.noContent().build(); }
    @PostMapping("/api/groups/{id}/invite/rotate") public Map<String,String> rotate(@PathVariable long id) { return Map.of("token",groups.rotate(user.id(),id)); }
    @GetMapping("/api/group-invites/{token}") public GroupService.Invitation preview(@PathVariable String token) { return groups.preview(user.optionalId(),token); }
    @GetMapping("/api/group-invites/{token}/avatar") public ResponseEntity<byte[]> inviteAvatar(@PathVariable String token) { return avatarResponse(groups.inviteAvatar(user.optionalId(),token)); }
    @PostMapping("/api/group-invites/{token}") public GroupService.Group join(@PathVariable String token) { return groups.join(user.id(),token); }
    @GetMapping("/api/groups/{id}/avatar") public ResponseEntity<byte[]> avatar(@PathVariable long id) { return avatarResponse(groups.avatar(user.id(),id)); }
    private ResponseEntity<byte[]> avatarResponse(String data) { if(data==null)return ResponseEntity.notFound().build(); int comma=data.indexOf(','); String type=data.substring(5,data.indexOf(';')); return ResponseEntity.ok().header("X-Content-Type-Options","nosniff").cacheControl(CacheControl.noStore()).contentType(MediaType.parseMediaType(type)).body(Base64.getDecoder().decode(data.substring(comma+1))); }
}
