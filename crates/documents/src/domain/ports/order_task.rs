//! Port for putting a marketplace order on the task made for it.

use std::future::Future;

use uuid::Uuid;

/// The seller's marketplace orders, as far as task creation touches them.
///
/// An order goes on a task only when its seller asks, after payment, while it
/// is open and on no task yet (the auth service's `Action::LinkTask` rule).
pub trait MarketplaceOrderTasks: Send + Sync {
    /// Whether `seller` may put `order_id` on a new task now.
    fn may_take_task(
        &self,
        order_id: Uuid,
        seller: &str,
    ) -> impl Future<Output = anyhow::Result<bool>> + Send;

    /// Put the order on `task_id`, if it may still take one. False when it
    /// no longer may (paid, canceled or linked meanwhile).
    fn put_on_task(
        &self,
        order_id: Uuid,
        seller: &str,
        task_id: &str,
    ) -> impl Future<Output = anyhow::Result<bool>> + Send;
}
