//! How a caller's instructions and a persona's saved ones combine.

#[cfg(test)]
mod test;

/// The instructions a session runs under: the persona's saved ones, then the
/// caller's (such as a design request) after them, so a surface adds context
/// without erasing how the person set up their agent. Blank parts drop out.
pub(super) fn stacked_instructions(
    persona: Option<String>,
    caller: Option<String>,
) -> Option<String> {
    let persona = persona.filter(|value| !value.trim().is_empty());
    let caller = caller.filter(|value| !value.trim().is_empty());
    match (persona, caller) {
        (Some(persona), Some(caller)) => Some(format!("{persona}\n\n{caller}")),
        (persona, caller) => caller.or(persona),
    }
}
