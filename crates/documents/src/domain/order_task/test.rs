use std::sync::Mutex;

use super::*;

/// Orders in memory: `may` answers the check, `put` the write.
struct Orders {
    may: bool,
    put: Result<bool, &'static str>,
    linked: Mutex<Vec<String>>,
}

impl MarketplaceOrderTasks for Orders {
    async fn may_take_task(&self, _: Uuid, _: &str) -> anyhow::Result<bool> {
        Ok(self.may)
    }
    async fn put_on_task(&self, _: Uuid, _: &str, task_id: &str) -> anyhow::Result<bool> {
        let put = self.put.map_err(anyhow::Error::msg)?;
        if put {
            self.linked.lock().unwrap().push(task_id.to_owned());
        }
        Ok(put)
    }
}

fn orders(may: bool, put: Result<bool, &'static str>) -> Orders {
    Orders {
        may,
        put,
        linked: Mutex::new(vec![]),
    }
}

const ORDER: Option<(Uuid, &str)> = Some((Uuid::nil(), "macro|seller@example.test"));

async fn run(
    orders: &Orders,
    order: Option<(Uuid, &str)>,
) -> (Result<String, OrderTaskError<()>>, bool, Vec<String>) {
    let made = Mutex::new(false);
    let removed = Mutex::new(Vec::new());
    let result = create_for_order(
        orders,
        order,
        async {
            *made.lock().unwrap() = true;
            Ok::<_, ()>("task-1".to_owned())
        },
        |id: &String| id.clone(),
        async |id| removed.lock().unwrap().push(id),
    )
    .await;
    let made = *made.lock().unwrap();
    (result, made, removed.into_inner().unwrap())
}

/// Must not break: Add to Tasks never leaves a task the order is not on.
#[tokio::test]
async fn a_task_the_order_cannot_go_on_is_never_left_behind() {
    // Refused up front: nothing is made.
    let (result, made, removed) = run(&orders(false, Ok(true)), ORDER).await;
    assert!(matches!(result, Err(OrderTaskError::Refused)));
    assert!(!made);
    assert!(removed.is_empty());

    // Taken meanwhile, or the write fails: the new task is removed.
    for put in [Ok(false), Err("database gone")] {
        let (result, made, removed) = run(&orders(true, put), ORDER).await;
        assert!(result.is_err());
        assert!(made);
        assert_eq!(removed, ["task-1"]);
    }

    // Linked: the task stays and carries the order.
    let linked = orders(true, Ok(true));
    let (result, _, removed) = run(&linked, ORDER).await;
    assert_eq!(result.unwrap(), "task-1");
    assert!(removed.is_empty());
    assert_eq!(*linked.linked.lock().unwrap(), ["task-1"]);

    // No order: a plain task, no order reads.
    let (result, made, removed) = run(&orders(false, Err("unused")), None).await;
    assert_eq!(result.unwrap(), "task-1");
    assert!(made && removed.is_empty());
}
