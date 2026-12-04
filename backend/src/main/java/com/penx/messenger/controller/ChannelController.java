package com.penx.messenger.controller;

import com.penx.messenger.service.ChannelService;
import com.penx.messenger.service.CurrentUser;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;
import java.util.*;

@RestController
public class ChannelController {
    private final ChannelService channels; private final CurrentUser user;
    public ChannelController(ChannelService channels,CurrentUser user){this.channels=channels;this.user=user;}
    public record Edit(String name,String description,String avatarUrl,String visibility,String slug,Boolean commentsEnabled) {}
    public record Role(String role,Boolean canPost,Boolean canManageMembers,Boolean canDeleteMessages,Boolean canPinMessages,Boolean canEditGroup,Boolean canInvite) {}
    public record Text(String text,Long replyToId) {}
    @PostMapping("/api/channels") public ChannelService.Channel create(@RequestBody Edit r){return channels.create(user.id(),r.name(),r.description(),r.avatarUrl(),r.visibility(),r.slug());}
    @GetMapping("/api/channels/search") public List<ChannelService.SearchResult> search(@RequestParam(defaultValue="") String q,@RequestParam(defaultValue="30") int limit,@RequestParam(defaultValue="0") int offset){return channels.search(user.id(),q,limit,offset);}
    @GetMapping("/api/channels/by-slug/{slug}") public ChannelService.Channel bySlug(@PathVariable String slug){return channels.bySlug(user.id(),slug);}
    @GetMapping("/api/channels/{id}") public ChannelService.Channel info(@PathVariable long id){return channels.info(user.id(),id);}
    @PatchMapping("/api/channels/{id}") public ChannelService.Channel update(@PathVariable long id,@RequestBody Edit r){return channels.update(user.id(),id,r.name(),r.description(),r.avatarUrl(),r.visibility(),r.slug(),r.commentsEnabled());}
    @DeleteMapping("/api/channels/{id}") public ResponseEntity<Void> delete(@PathVariable long id){channels.delete(user.id(),id);return ResponseEntity.noContent().build();}
    @PostMapping("/api/channels/{id}/subscribe") public ChannelService.Channel subscribe(@PathVariable long id){return channels.subscribe(user.id(),id);}
    @DeleteMapping("/api/channels/{id}/subscribe") public ResponseEntity<Void> unsubscribe(@PathVariable long id){channels.unsubscribe(user.id(),id);return ResponseEntity.noContent().build();}
    @GetMapping("/api/channels/{id}/subscribers") public List<ChannelService.Subscriber> subscribers(@PathVariable long id,@RequestParam(defaultValue="50") int limit,@RequestParam(defaultValue="0") int offset){return channels.subscribers(user.id(),id,limit,offset,false);}
    @GetMapping("/api/channels/{id}/bans") public List<ChannelService.Subscriber> bans(@PathVariable long id,@RequestParam(defaultValue="50") int limit,@RequestParam(defaultValue="0") int offset){return channels.subscribers(user.id(),id,limit,offset,true);}
    @PatchMapping("/api/channels/{id}/members/{target}") public ResponseEntity<Void> role(@PathVariable long id,@PathVariable long target,@RequestBody Role r){channels.role(user.id(),id,target,r.role(),r.canPost(),r.canManageMembers(),r.canDeleteMessages(),r.canPinMessages(),r.canEditGroup(),r.canInvite());return ResponseEntity.noContent().build();}
    @PostMapping("/api/channels/{id}/members/{target}/ban") public ResponseEntity<Void> ban(@PathVariable long id,@PathVariable long target){channels.ban(user.id(),id,target);return ResponseEntity.noContent().build();}
    @DeleteMapping("/api/channels/{id}/bans/{target}") public ResponseEntity<Void> unban(@PathVariable long id,@PathVariable long target){channels.unban(user.id(),id,target);return ResponseEntity.noContent().build();}
    @PostMapping("/api/channels/{id}/invite/rotate") public Map<String,String> rotate(@PathVariable long id){return Map.of("token",channels.rotate(user.id(),id));}
    @GetMapping("/api/channel-invites/{token}") public ChannelService.Invitation preview(@PathVariable String token){return channels.preview(user.optionalId(),token);}
    @PostMapping("/api/channel-invites/{token}") public ChannelService.Channel join(@PathVariable String token){return channels.join(user.id(),token);}
    @GetMapping("/api/channel-invites/{token}/avatar") public ResponseEntity<byte[]> inviteAvatar(@PathVariable String token){return avatar(channels.inviteAvatar(user.optionalId(),token));}
    @GetMapping("/api/channels/{id}/avatar") public ResponseEntity<byte[]> channelAvatar(@PathVariable long id){return avatar(channels.avatar(user.id(),id));}
    private ResponseEntity<byte[]> avatar(String data){if(data==null)return ResponseEntity.notFound().build();int comma=data.indexOf(',');String type=data.substring(5,data.indexOf(';'));return ResponseEntity.ok().header("X-Content-Type-Options","nosniff").cacheControl(CacheControl.noStore()).contentType(MediaType.parseMediaType(type)).body(Base64.getDecoder().decode(data.substring(comma+1)));}
    @GetMapping("/api/channels/{id}/posts/{post}/comments") public List<ChannelService.Comment> comments(@PathVariable long id,@PathVariable long post,@RequestParam(defaultValue="50") int limit,@RequestParam(defaultValue="0") int offset){return channels.comments(user.id(),id,post,limit,offset);}
    @PostMapping("/api/channels/{id}/posts/{post}/comments") public ChannelService.Comment comment(@PathVariable long id,@PathVariable long post,@RequestBody Text r){return channels.createComment(user.id(),id,post,r.text(),r.replyToId());}
    @PatchMapping("/api/channels/{id}/posts/{post}/comments/{comment}") public ResponseEntity<Void> edit(@PathVariable long id,@PathVariable long post,@PathVariable long comment,@RequestBody Text r){channels.editComment(user.id(),id,post,comment,r.text());return ResponseEntity.noContent().build();}
    @DeleteMapping("/api/channels/{id}/posts/{post}/comments/{comment}") public ResponseEntity<Void> deleteComment(@PathVariable long id,@PathVariable long post,@PathVariable long comment){channels.deleteComment(user.id(),id,post,comment);return ResponseEntity.noContent().build();}
    @PostMapping("/api/channels/{id}/posts/{post}/views") public ResponseEntity<Void> view(@PathVariable long id,@PathVariable long post){channels.viewPost(user.id(),id,post);return ResponseEntity.noContent().build();}
}
