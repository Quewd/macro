//! Who manages an agent teammate's connections: the person who invited it,
//! while they are on its team. Nobody else, the teammate included.

use connectors::inbound::managed::ManagedAccounts;
use quewd_user_id::user_id::QuewdUserIdStr;
use std::future::Future;
use std::pin::Pin;
use team_agents::domain::models::TeamAgentManager;
use team_agents::domain::ports::TeamAgentManagers;

/// [`ManagedAccounts`] over `team_agents`.
pub struct TeammateOwners<Managers>(pub Managers);

impl<Managers: TeamAgentManagers> ManagedAccounts for TeammateOwners<Managers> {
    fn manages<'a>(
        &'a self,
        manager: &'a QuewdUserIdStr<'static>,
        account: &'a QuewdUserIdStr<'static>,
    ) -> Pin<Box<dyn Future<Output = Result<bool, rootcause::Report>> + Send + 'a>> {
        Box::pin(async move {
            let current = self
                .0
                .manager(account)
                .await
                .map_err(|error| rootcause::report!("could not read a teammate: {error}"))?;
            Ok(matches!(current, TeamAgentManager::ManagedBy(owner) if owner == *manager))
        })
    }

    fn is_managed<'a>(
        &'a self,
        account: &'a QuewdUserIdStr<'static>,
    ) -> Pin<Box<dyn Future<Output = Result<bool, rootcause::Report>> + Send + 'a>> {
        Box::pin(async move {
            let current = self
                .0
                .manager(account)
                .await
                .map_err(|error| rootcause::report!("could not read a teammate: {error}"))?;
            Ok(current != TeamAgentManager::NotATeammate)
        })
    }
}
