package com.gsn.wisen.account;

import org.springframework.data.jpa.repository.JpaRepository;

public interface AccountRepos {
    interface UserRepo extends JpaRepository<UserEntity, String> {}
    interface RolePermRepo extends JpaRepository<RolePermEntity, String> {}
}
