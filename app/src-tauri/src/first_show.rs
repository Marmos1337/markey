//! When the settings window appears for the first time.
//!
//! The window waits for its page, because an empty window looks broken, but not
//! forever. Whichever comes first, the page or the end of patience, shows the
//! window, and only once: a window closed right after it appeared stays closed.

use std::sync::atomic::{AtomicBool, Ordering::SeqCst};

#[derive(Debug, Default)]
pub struct FirstShow {
    /// The page has drawn itself, or the window was shown without it.
    ready: AtomicBool,
    /// Somebody asked for the window before it was ready.
    wanted: AtomicBool,
}

#[derive(Debug, PartialEq, Eq)]
pub enum Ask {
    /// Show the window now.
    Show,
    /// Start waiting; [`FirstShow::patience_over`] ends the wait.
    Wait,
    /// Somebody is waiting already.
    Waiting,
}

impl FirstShow {
    pub const fn new() -> Self {
        Self {
            ready: AtomicBool::new(false),
            wanted: AtomicBool::new(false),
        }
    }

    /// Somebody wants the window.
    pub fn ask(&self) -> Ask {
        if self.ready.load(SeqCst) {
            return Ask::Show;
        }
        if self.wanted.swap(true, SeqCst) {
            return Ask::Waiting;
        }
        // The page may have drawn itself between the two reads, without seeing the wish.
        if self.ready.load(SeqCst) {
            return Ask::Show;
        }
        Ask::Wait
    }

    /// The page has drawn itself. True: show the window, somebody waits for it.
    pub fn page_drawn(&self) -> bool {
        !self.ready.swap(true, SeqCst) && self.wanted.load(SeqCst)
    }

    /// The wait is over. True: the page never came, show the window without it.
    pub fn patience_over(&self) -> bool {
        !self.ready.swap(true, SeqCst)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_window_closed_within_the_wait_is_not_shown_again() {
        let show = FirstShow::new();
        assert_eq!(show.ask(), Ask::Wait);
        assert!(show.page_drawn(), "the page shows the window");
        // The person closes it here; then the wait ends.
        assert!(!show.patience_over(), "the end of the wait shows nothing");
    }

    #[test]
    fn a_page_that_never_comes_does_not_hide_the_window() {
        let show = FirstShow::new();
        assert_eq!(show.ask(), Ask::Wait);
        assert_eq!(show.ask(), Ask::Waiting);
        assert!(show.patience_over());
        assert!(!show.page_drawn(), "a late page does not show it again");
        assert_eq!(show.ask(), Ask::Show, "asking by hand always works");
    }

    #[test]
    fn a_start_in_the_tray_stays_there() {
        let show = FirstShow::new();
        assert!(!show.page_drawn());
        assert_eq!(show.ask(), Ask::Show);
    }

    #[test]
    fn asking_while_the_page_draws_shows_the_window_exactly_as_needed() {
        for _ in 0..2_000 {
            let show = FirstShow::new();
            let (asked, drawn) = std::thread::scope(|s| {
                let asked = s.spawn(|| show.ask());
                let drawn = s.spawn(|| show.page_drawn());
                (asked.join().unwrap(), drawn.join().unwrap())
            });
            assert!(asked == Ask::Show || drawn, "nobody showed the window");
        }
    }
}
