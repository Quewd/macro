//! The owner's teleprompter scripts: the briefs of the orders they still have
//! to film, read from the marketplace orders they sell.
//!
//! One account only (`SFX_LIBRARY_OWNER_ID`, the owner the Sounds library
//! uses). To every other account, and while the owner is unset, the scripts do
//! not exist: [`OrderError::NotFound`], before any order is read.

use std::sync::Arc;

use chrono::{DateTime, Utc};
use serde::Serialize;
use uuid::Uuid;

use crate::domain::marketplace_orders::{OrderStatus, Role};
use crate::service::marketplace_orders::{Order, OrderError, OrderStore};

/// An order to film, with the buyer's brief exactly as they wrote it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OrderScript {
    /// The order.
    pub order_id: Uuid,
    /// What was bought.
    pub title: String,
    /// The buyer's shown name.
    pub client_name: String,
    /// The buyer's brief, untouched; empty when they wrote none.
    pub brief: String,
    /// Where the order is.
    pub status: OrderStatus,
    /// Due date, if it has one.
    pub due_at: Option<DateTime<Utc>>,
    /// When it was ordered.
    pub created_at: DateTime<Utc>,
}

impl From<Order> for OrderScript {
    fn from(order: Order) -> Self {
        Self {
            order_id: order.id,
            title: order.title,
            client_name: order.buyer_name,
            brief: order.brief,
            status: order.status,
            due_at: order.due_at,
            created_at: order.created_at,
        }
    }
}

/// Reads the owner's scripts.
#[derive(Debug)]
pub struct Teleprompter<S> {
    store: Arc<S>,
    owner: Option<Arc<str>>,
}

impl<S> Clone for Teleprompter<S> {
    fn clone(&self) -> Self {
        Self {
            store: Arc::clone(&self.store),
            owner: self.owner.clone(),
        }
    }
}

impl<S: OrderStore> Teleprompter<S> {
    /// `owner`: the only account that may read scripts; unset or blank turns
    /// the teleprompter off for everyone.
    pub fn new(store: S, owner: Option<&str>) -> Self {
        Self {
            store: Arc::new(store),
            owner: owner
                .map(str::trim)
                .filter(|owner| !owner.is_empty())
                .map(Arc::from),
        }
    }

    /// The orders `caller` still has to film, soonest due first, then those
    /// with no due date, oldest first.
    #[tracing::instrument(name = "teleprompter.scripts", skip_all)]
    pub async fn scripts(&self, caller: &str) -> Result<Vec<OrderScript>, OrderError> {
        if self.owner.as_deref() != Some(caller) {
            return Err(OrderError::NotFound);
        }
        let mut orders: Vec<Order> = self
            .store
            .for_person(caller)
            .await
            .map_err(|error| OrderError::Internal(anyhow::Error::new(error)))?
            .into_iter()
            .filter(|order| order.role(caller) == Some(Role::Seller))
            .filter(|order| {
                matches!(
                    order.status,
                    OrderStatus::InProgress | OrderStatus::InRevision
                )
            })
            .collect();
        orders.sort_by_key(|order| (order.due_at.is_none(), order.due_at, order.created_at));
        Ok(orders.into_iter().map(OrderScript::from).collect())
    }
}
