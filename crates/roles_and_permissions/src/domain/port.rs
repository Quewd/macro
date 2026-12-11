//! Contains the port logic for roles and permissions

use std::collections::HashSet;

use quewd_user_id::{cowlike::CowLike, user_id::MacroUserIdStr};

use crate::domain::model::{
    Permission, PermissionId, ProductTier, RoleId, SubscriptionStatus, UserRolesAndPermissionsError,
};

#[cfg(test)]
mod test;

/// The UserRolesAndPermissionsRepository defines a set of actions to perform on the users roles and permissions
pub trait UserRolesAndPermissionsRepository: Clone + Send + Sync + 'static {
    /// Gets the roles for a MacroUserID
    fn get_user_roles(
        &self,
        user_id: &MacroUserIdStr<'_>,
    ) -> impl Future<Output = Result<HashSet<RoleId>, UserRolesAndPermissionsError>> + Send;

    /// Gets the permissiosn for a MacroUserID
    fn get_user_permissions(
        &self,
        user_id: &MacroUserIdStr<'_>,
    ) -> impl Future<Output = Result<HashSet<Permission>, UserRolesAndPermissionsError>> + Send;
    /// Adds roles with the provided ids to a user
    fn add_roles_to_user(
        &self,
        user_id: &MacroUserIdStr<'_>,
        role_ids: &[RoleId],
    ) -> impl Future<Output = Result<(), UserRolesAndPermissionsError>> + Send;
    /// Removes roles from a user
    fn remove_roles_from_user(
        &self,
        user_id: &MacroUserIdStr<'_>,
        role_ids: &[RoleId],
    ) -> impl Future<Output = Result<(), UserRolesAndPermissionsError>> + Send;
}

/// The UserRolesAndPermissionsService defines a set of actions to perform on the users for their roles and permissions
pub trait UserRolesAndPermissionsService: Clone + Send + Sync + 'static {
    /// Gets the users roles
    fn get_user_roles(
        &self,
        user_id: &MacroUserIdStr<'_>,
    ) -> impl Future<Output = Result<HashSet<RoleId>, UserRolesAndPermissionsError>> + Send;

    /// Gets the users permissions
    fn get_user_permissions(
        &self,
        user_id: &MacroUserIdStr<'_>,
    ) -> impl Future<Output = Result<HashSet<PermissionId>, UserRolesAndPermissionsError>> + Send;

    /// Given a user id and a subscription status, update the user's roles accordingly
    fn update_user_roles_and_permissions_for_subscription(
        &self,
        user_id: &MacroUserIdStr<'_>,
        subscription_status: SubscriptionStatus,
        product_tier: ProductTier,
    ) -> impl Future<Output = Result<(), UserRolesAndPermissionsError>> + Send;

    /// Given a user id, upserts the roles for the user
    fn dangerous_upsert_roles_for_user(
        &self,
        user_id: &MacroUserIdStr<'_>,
        role_ids: non_empty::NonEmpty<&[RoleId]>,
    ) -> impl Future<Output = Result<(), UserRolesAndPermissionsError>> + Send;

    /// Removes roles from a user
    fn dangerous_remove_roles_from_user(
        &self,
        user_id: &MacroUserIdStr<'_>,
        role_ids: &non_empty::NonEmpty<&[RoleId]>,
    ) -> impl Future<Output = Result<(), UserRolesAndPermissionsError>> + Send;
}

/// A staff lookup's pending result.
pub type StaffFuture<'a, T> =
    std::pin::Pin<Box<dyn Future<Output = Result<T, UserRolesAndPermissionsError>> + Send + 'a>>;

/// Who counts as Quewd staff: accounts holding the admin panel permission
/// (`write:admin_panel`, through the `super_admin` role). The one staff rule:
/// never an email domain.
pub trait StaffDirectory: Send + Sync {
    /// Staff user ids, at most [`MAX_STAFF`].
    fn staff_user_ids(&self) -> StaffFuture<'_, Vec<MacroUserIdStr<'static>>>;

    /// Which of `users` are staff.
    fn staff_among<'a>(
        &'a self,
        users: &'a [MacroUserIdStr<'static>],
    ) -> StaffFuture<'a, HashSet<MacroUserIdStr<'static>>>;
}

impl<T: StaffDirectory + ?Sized> StaffDirectory for std::sync::Arc<T> {
    fn staff_user_ids(&self) -> StaffFuture<'_, Vec<MacroUserIdStr<'static>>> {
        (**self).staff_user_ids()
    }

    fn staff_among<'a>(
        &'a self,
        users: &'a [MacroUserIdStr<'static>],
    ) -> StaffFuture<'a, HashSet<MacroUserIdStr<'static>>> {
        (**self).staff_among(users)
    }
}

/// Whether `user` is staff.
pub async fn is_staff(
    staff: &(impl StaffDirectory + ?Sized),
    user: &MacroUserIdStr<'_>,
) -> Result<bool, UserRolesAndPermissionsError> {
    let user = user.clone().into_owned();
    Ok(staff
        .staff_among(std::slice::from_ref(&user))
        .await?
        .contains(&user))
}

/// A directory with no staff: what a caller gets when none is configured, so
/// a missing lookup refuses staff-only work instead of admitting it.
#[derive(Debug, Clone, Copy, Default)]
pub struct NoStaff;

impl StaffDirectory for NoStaff {
    fn staff_user_ids(&self) -> StaffFuture<'_, Vec<MacroUserIdStr<'static>>> {
        Box::pin(async { Ok(Vec::new()) })
    }

    fn staff_among<'a>(
        &'a self,
        _users: &'a [MacroUserIdStr<'static>],
    ) -> StaffFuture<'a, HashSet<MacroUserIdStr<'static>>> {
        Box::pin(async { Ok(HashSet::new()) })
    }
}

/// A fixed staff list, for tests and composition roots that already know it.
#[derive(Debug, Clone, Default)]
pub struct StaffList(pub Vec<MacroUserIdStr<'static>>);

impl StaffDirectory for StaffList {
    fn staff_user_ids(&self) -> StaffFuture<'_, Vec<MacroUserIdStr<'static>>> {
        Box::pin(async { Ok(self.0.clone()) })
    }

    fn staff_among<'a>(
        &'a self,
        users: &'a [MacroUserIdStr<'static>],
    ) -> StaffFuture<'a, HashSet<MacroUserIdStr<'static>>> {
        Box::pin(async {
            Ok(users
                .iter()
                .filter(|user| self.0.contains(user))
                .cloned()
                .collect())
        })
    }
}

/// Most staff accounts a lookup returns.
pub const MAX_STAFF: i64 = 50;
