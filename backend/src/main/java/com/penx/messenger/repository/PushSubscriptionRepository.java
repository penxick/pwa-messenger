package com.penx.messenger.repository;

import com.penx.messenger.entity.PushSubscriptionEntity;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.List;
import java.util.Optional;

public interface PushSubscriptionRepository extends JpaRepository<PushSubscriptionEntity, Long> {
    List<PushSubscriptionEntity> findByUserId(Long userId);
    long countByUserId(Long userId);
    Optional<PushSubscriptionEntity> findByEndpoint(String endpoint);
}
