// Репозиторий пользователя: отвечает за работу с таблицей users через Spring Data JPA.
package com.penx.messenger.repository;

import com.penx.messenger.entity.User;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.data.domain.Pageable;
import java.util.List;

import java.util.Optional;

public interface UserRepository extends JpaRepository<User, Long> {
    Optional<User> findByPublicId(String publicId);
    Optional<User> findByUsername(String username);
    Optional<User> findByEmail(String email);

    boolean existsByPublicId(String publicId);
    boolean existsByEmail(String email);

    @Query("select u from User u where lower(u.publicId) like concat(lower(:prefix), '%') and u.id <> :excludeId order by lower(u.publicId) asc")
    List<User> searchByPublicIdPrefix(@Param("prefix") String prefix,
                                      @Param("excludeId") Long excludeId,
                                      Pageable pageable);
}