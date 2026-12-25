//! Where the Anthropic API key lives: a sealed file on macOS
//! ([`crate::sealed`]), the Credential Manager on Windows, never the settings
//! file.
//!
//! Not the macOS Keychain: up to 0.3.4 the key was there, and after an update
//! the system asked for the login password at every start. The old item is
//! neither read nor removed, because either could bring that window up; the
//! key has to be entered once more.
//!
//! Older builds kept the key in `settings.json`, readable by any process of
//! the user. [`crate::settings`] moves it here on first launch and rewrites
//! the file without it.

/// One secret, stored outside the settings file.
pub trait SecretStore: Send + Sync {
    /// The stored key, or `None` when there is none.
    fn get(&self) -> Result<Option<String>, String>;
    /// Store `value`, replacing any previous one.
    fn set(&self, value: &str) -> Result<(), String>;
    /// Remove the key; not an error when there is none.
    fn delete(&self) -> Result<(), String>;
}

/// Credential target name.
#[cfg(target_os = "windows")]
pub const SERVICE: &str = "com.marmos.markey";
/// What the secret is.
#[cfg(target_os = "windows")]
pub const ACCOUNT: &str = "anthropic-api-key";

/// The platform's own store.
pub fn system() -> Box<dyn SecretStore> {
    #[cfg(target_os = "macos")]
    {
        Box::new(SealedKey(crate::sealed::api_key()))
    }
    #[cfg(target_os = "windows")]
    {
        Box::new(windows::CredentialManager)
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        Box::new(Unavailable)
    }
}

/// No OS store on this platform: the key cannot be kept, so the assist stays
/// off rather than writing the key to a file.
#[cfg(not(any(target_os = "macos", target_os = "windows")))]
struct Unavailable;

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
impl SecretStore for Unavailable {
    fn get(&self) -> Result<Option<String>, String> {
        Ok(None)
    }
    fn set(&self, _value: &str) -> Result<(), String> {
        Err("no secure storage on this platform".into())
    }
    fn delete(&self) -> Result<(), String> {
        Ok(())
    }
}

/// The key in its sealed file.
#[cfg(target_os = "macos")]
struct SealedKey(std::sync::Arc<dyn crate::sealed::SealedStore>);

#[cfg(target_os = "macos")]
impl SecretStore for SealedKey {
    fn get(&self) -> Result<Option<String>, String> {
        self.0
            .load()
            .map(String::from_utf8)
            .transpose()
            .map_err(|_| "the stored key is not text".to_string())
    }
    fn set(&self, value: &str) -> Result<(), String> {
        self.0.save(value.as_bytes())
    }
    fn delete(&self) -> Result<(), String> {
        self.0.clear()
    }
}

#[cfg(target_os = "windows")]
mod windows {
    use super::{SecretStore, ACCOUNT, SERVICE};
    use windows::core::{PCWSTR, PWSTR};
    use windows::Win32::Foundation::ERROR_NOT_FOUND;
    use windows::Win32::Security::Credentials::{
        CredDeleteW, CredFree, CredReadW, CredWriteW, CREDENTIALW, CRED_PERSIST_LOCAL_MACHINE,
        CRED_TYPE_GENERIC,
    };

    pub struct CredentialManager;

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    fn target() -> Vec<u16> {
        wide(&format!("{SERVICE}/{ACCOUNT}"))
    }

    fn not_found(e: &windows::core::Error) -> bool {
        e.code() == ERROR_NOT_FOUND.to_hresult()
    }

    impl SecretStore for CredentialManager {
        fn get(&self) -> Result<Option<String>, String> {
            let target = target();
            let mut cred: *mut CREDENTIALW = std::ptr::null_mut();
            let read =
                unsafe { CredReadW(PCWSTR(target.as_ptr()), CRED_TYPE_GENERIC, None, &mut cred) };
            if let Err(e) = read {
                return if not_found(&e) {
                    Ok(None)
                } else {
                    Err(e.to_string())
                };
            }
            let value = unsafe {
                let c = &*cred;
                let bytes =
                    std::slice::from_raw_parts(c.CredentialBlob, c.CredentialBlobSize as usize);
                let text = String::from_utf8(bytes.to_vec());
                CredFree(cred as *const _);
                text
            };
            value
                .map(Some)
                .map_err(|_| "the stored key is not text".to_string())
        }

        fn set(&self, value: &str) -> Result<(), String> {
            let mut target = target();
            let mut user = wide(ACCOUNT);
            let mut blob = value.as_bytes().to_vec();
            let cred = CREDENTIALW {
                Type: CRED_TYPE_GENERIC,
                TargetName: PWSTR(target.as_mut_ptr()),
                CredentialBlobSize: blob.len() as u32,
                CredentialBlob: blob.as_mut_ptr(),
                Persist: CRED_PERSIST_LOCAL_MACHINE,
                UserName: PWSTR(user.as_mut_ptr()),
                ..Default::default()
            };
            unsafe { CredWriteW(&cred, 0) }.map_err(|e| e.to_string())
        }

        fn delete(&self) -> Result<(), String> {
            let target = target();
            match unsafe { CredDeleteW(PCWSTR(target.as_ptr()), CRED_TYPE_GENERIC, None) } {
                Ok(()) => Ok(()),
                Err(e) if not_found(&e) => Ok(()),
                Err(e) => Err(e.to_string()),
            }
        }
    }
}

/// An in-memory store for tests.
#[cfg(test)]
#[derive(Default)]
pub struct MemoryStore {
    pub value: std::sync::Mutex<Option<String>>,
    pub fail: bool,
}

#[cfg(test)]
impl SecretStore for MemoryStore {
    fn get(&self) -> Result<Option<String>, String> {
        Ok(self.value.lock().unwrap().clone())
    }
    fn set(&self, value: &str) -> Result<(), String> {
        if self.fail {
            return Err("locked".into());
        }
        *self.value.lock().unwrap() = Some(value.to_string());
        Ok(())
    }
    fn delete(&self) -> Result<(), String> {
        *self.value.lock().unwrap() = None;
        Ok(())
    }
}

#[cfg(all(test, target_os = "macos"))]
mod tests {
    use super::*;
    use crate::sealed::{MemoryStore as Sealed, SealedStore};

    #[test]
    fn the_key_goes_through_the_sealed_file() {
        let file = std::sync::Arc::new(Sealed::default());
        let store = SealedKey(file.clone());
        assert_eq!(store.get(), Ok(None));
        store.set("sk-ant-test").unwrap();
        assert_eq!(file.load().as_deref(), Some(&b"sk-ant-test"[..]));
        assert_eq!(store.get(), Ok(Some("sk-ant-test".into())));
        store.delete().unwrap();
        assert_eq!(store.get(), Ok(None));

        // A file that is not text is a reason to say so, never to use it.
        file.save(&[0xff, 0xfe]).unwrap();
        assert!(store.get().is_err());
        // A disk that refuses is told to the caller.
        file.fail.store(true, std::sync::atomic::Ordering::SeqCst);
        assert!(store.set("other").is_err());
    }
}
