package com.penx.messenger.controller;

import com.penx.messenger.service.CurrentUser;
import com.penx.messenger.service.StoryService;
import org.springframework.core.io.InputStreamResource;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import java.io.IOException;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/stories")
public class StoryController {
    private final StoryService stories;
    private final CurrentUser user;
    public StoryController(StoryService stories, CurrentUser user) { this.stories=stories; this.user=user; }

    @GetMapping public List<StoryService.Author> list(@RequestParam(defaultValue="30") int limit,@RequestParam(defaultValue="0") int offset) { return stories.list(user.id(),limit,offset); }
    @PostMapping(consumes=MediaType.MULTIPART_FORM_DATA_VALUE)
    public Map<String,Long> create(@RequestParam MultipartFile file, @RequestParam(defaultValue="") String description,
            @RequestParam(defaultValue="ALL") String visibility,
            @RequestParam(required=false) List<Long> selectedUserIds,
            @RequestParam(required=false) List<Long> excludedUserIds,
            @RequestParam(defaultValue="false") boolean saveToProfile) throws IOException {
        return Map.of("id",stories.create(user.id(),file,description,visibility,selectedUserIds,excludedUserIds,saveToProfile));
    }
    @GetMapping("/profile/{authorId}") public List<StoryService.Story> profile(@PathVariable long authorId,@RequestParam(defaultValue="30") int limit,@RequestParam(defaultValue="0") int offset) { return stories.profile(user.id(),authorId,limit,offset); }
    @GetMapping("/{id}/reference") public StoryService.Reference reference(@PathVariable long id) { return stories.reference(id,user.id()); }
    @GetMapping("/{id}/media") public ResponseEntity<InputStreamResource> media(@PathVariable long id) throws IOException {
        var media=stories.media(id,user.id());
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).contentType(MediaType.parseMediaType(media.type()))
            .body(new InputStreamResource(media.input()));
    }
    @GetMapping("/{id}/thumbnail") public ResponseEntity<InputStreamResource> thumbnail(@PathVariable long id) throws IOException {
        var media=stories.thumbnail(id,user.id());
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).contentType(MediaType.IMAGE_JPEG)
            .body(new InputStreamResource(media.input()));
    }
    @GetMapping("/{id}/compatible") public ResponseEntity<org.springframework.core.io.Resource> compatible(@PathVariable long id) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).contentType(MediaType.valueOf("video/mp4"))
            .body(stories.compatible(id,user.id()));
    }
    @PostMapping("/{id}/views") public ResponseEntity<Void> view(@PathVariable long id) { stories.view(id,user.id()); return ResponseEntity.noContent().build(); }
    @GetMapping("/{id}/views") public List<StoryService.Viewer> views(@PathVariable long id,@RequestParam(defaultValue="50") int limit,@RequestParam(defaultValue="0") int offset) { return stories.viewers(id,user.id(),limit,offset); }
    @DeleteMapping("/{id}") public ResponseEntity<Void> delete(@PathVariable long id) { stories.delete(id,user.id()); return ResponseEntity.noContent().build(); }
    public record Reply(String text) {}
    @PostMapping("/{id}/reply") public ResponseEntity<Void> reply(@PathVariable long id,@RequestBody Reply reply) {
        stories.reply(id,user.id(),reply.text()); return ResponseEntity.noContent().build();
    }
}
