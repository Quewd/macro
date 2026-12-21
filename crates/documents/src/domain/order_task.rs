//! A new task that carries the seller's marketplace order ("Add to Tasks"):
//! one request makes the task and puts the order on it, and never leaves a
//! task the order is not on.

use std::future::Future;

use uuid::Uuid;

use super::ports::order_task::MarketplaceOrderTasks;

#[cfg(test)]
mod test;

/// Why a task for an order was not made.
#[derive(Debug)]
pub enum OrderTaskError<E> {
    /// The order may not go on a new task (not the caller's, unpaid,
    /// canceled or already on one). Nothing was made, or what was made was
    /// removed.
    Refused,
    /// Reading or writing the order failed; anything made was removed.
    Store(anyhow::Error),
    /// Making the task failed.
    Create(E),
}

/// Makes a task with `create` and, when `order` is given, puts that order on
/// it. The order is checked before anything is made; if it cannot be put on
/// the new task, `remove` takes the task back.
pub async fn create_for_order<O, T, E, Fut>(
    orders: &O,
    order: Option<(Uuid, &str)>,
    create: Fut,
    task_id: impl Fn(&T) -> String,
    remove: impl AsyncFnOnce(String),
) -> Result<T, OrderTaskError<E>>
where
    O: MarketplaceOrderTasks,
    Fut: Future<Output = Result<T, E>>,
{
    let Some((order_id, seller)) = order else {
        return create.await.map_err(OrderTaskError::Create);
    };
    if !orders
        .may_take_task(order_id, seller)
        .await
        .map_err(OrderTaskError::Store)?
    {
        return Err(OrderTaskError::Refused);
    }
    let created = create.await.map_err(OrderTaskError::Create)?;
    let id = task_id(&created);
    match orders.put_on_task(order_id, seller, &id).await {
        Ok(true) => Ok(created),
        Ok(false) => {
            remove(id).await;
            Err(OrderTaskError::Refused)
        }
        Err(error) => {
            remove(id).await;
            Err(OrderTaskError::Store(error))
        }
    }
}
