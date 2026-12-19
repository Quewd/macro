INSERT INTO "macro_user" ("id", "username", "email", "stripe_customer_id") VALUES
('a1111111-1111-1111-1111-111111111111', 'user@user.example.com', 'user@user.example.com', 'cus_1234'),
('a2222222-2222-2222-2222-222222222222', 'user2@user.example.com', 'user2@user.example.com', 'cus_12345');

INSERT INTO "User" ("id", "email", "name", "stripeCustomerId", "macro_user_id") VALUES
('macro|user@user.example.com', 'user@user.example.com', 'User', 'cus_1234', 'a1111111-1111-1111-1111-111111111111'),
('macro|user2@user.example.com', 'user2@user.example.com', 'User2', 'cus_12345', 'a2222222-2222-2222-2222-222222222222');

INSERT INTO "Permission" ("id", "description") VALUES
('permission-one', 'Permission One'),
('permission-two', 'Permission Two'),
('permission-three', 'Permission Three');

INSERT INTO "Role" ("id", "description") VALUES
('role-one', 'Role One'),
('role-two', 'Role Two'),
('role-three', 'Role Three');

INSERT INTO "RolesOnPermissions" ("permissionId", "roleId") VALUES
('permission-one', 'role-one'),
('permission-three', 'role-one'),
('permission-two', 'role-two'),
('permission-three', 'role-three');

INSERT INTO "RolesOnUsers" ("userId", "roleId") VALUES
('macro|user@user.example.com', 'role-one'),
('macro|user@user.example.com', 'role-three'),
('macro|user2@user.example.com', 'role-two');
