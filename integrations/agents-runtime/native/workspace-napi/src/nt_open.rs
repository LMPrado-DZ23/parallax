use std::ptr;
use windows_sys::Win32::{
    Foundation::{CloseHandle, HANDLE},
    Storage::FileSystem::{
        FileAttributeTagInfo, FileStandardInfo, GetFileInformationByHandleEx, GetFileType,
        FILE_ADD_FILE, FILE_ATTRIBUTE_REPARSE_POINT, FILE_ATTRIBUTE_TAG_INFO, FILE_DELETE_CHILD,
        FILE_LIST_DIRECTORY, FILE_READ_ATTRIBUTES, FILE_READ_DATA, FILE_SHARE_READ,
        FILE_SHARE_WRITE, FILE_STANDARD_INFO, FILE_TRAVERSE, FILE_TYPE_DISK,
    },
};

const OBJ_CASE_INSENSITIVE: u32 = 0x40;
const OBJ_DONT_REPARSE: u32 = 0x1000;
const FILE_OPEN: u32 = 1;
const FILE_DIRECTORY_FILE: u32 = 1;
const FILE_NON_DIRECTORY_FILE: u32 = 0x40;
const FILE_SYNCHRONOUS_IO_NONALERT: u32 = 0x20;

#[repr(C)]
struct UnicodeString {
    length: u16,
    maximum_length: u16,
    buffer: *mut u16,
}

/// Atomically publish bytes under a held, validated parent directory.
/// The temporary is created relative to that handle and renamed within the
/// same directory; failures delete the temporary through its own handle.
pub fn install_relative(parent: HANDLE, destination: &str, bytes: &[u8]) -> Result<(), String> {
    use std::sync::atomic::{AtomicU64, Ordering};
    use windows_sys::Win32::Storage::FileSystem::WriteFile;
    use windows_sys::Win32::Storage::FileSystem::{
        FileDispositionInfo, SetFileInformationByHandle, FILE_DISPOSITION_INFO,
    };

    static NEXT_TEMP: AtomicU64 = AtomicU64::new(0);
    if destination.is_empty()
        || destination.contains(['\\', '/', '\0'])
        || destination == "."
        || destination == ".."
    {
        return Err("single safe destination component required".to_owned());
    }
    let temp = loop {
        let seq = NEXT_TEMP.fetch_add(1, Ordering::Relaxed);
        let candidate = format!(".parallax-addon-{}-{seq:016x}.tmp", std::process::id());
        match create_file_relative(parent, &candidate) {
            Ok(handle) => break handle,
            Err(e) if e.contains("0xc0000035") => continue,
            Err(e) => return Err(e),
        }
    };
    let result = (|| {
        let mut offset = 0usize;
        while offset < bytes.len() {
            let chunk = (bytes.len() - offset).min(u32::MAX as usize);
            let mut written = 0u32;
            let ok = unsafe {
                WriteFile(
                    temp.raw(),
                    bytes[offset..].as_ptr(),
                    chunk as u32,
                    &mut written,
                    ptr::null_mut(),
                )
            };
            if ok == 0 || written == 0 {
                return Err(format!(
                    "write temporary addon failed: {}",
                    std::io::Error::last_os_error()
                ));
            }
            offset += written as usize;
        }
        let mut name: Vec<u16> = destination.encode_utf16().collect();
        let name_bytes = u32::try_from(
            name.len()
                .checked_mul(2)
                .ok_or_else(|| "destination name too long".to_owned())?,
        )
        .map_err(|_| "destination name too long".to_owned())?;
        if name_bytes == 0 || name_bytes > u16::MAX as u32 {
            return Err("destination name too long".to_owned());
        }
        let size = std::mem::size_of::<NativeRenameInformation>()
            .checked_add(name.len() * 2)
            .ok_or_else(|| "rename buffer too large".to_owned())?;
        let mut storage = vec![0u64; size.div_ceil(8)];
        let info = storage.as_mut_ptr().cast::<NativeRenameInformation>();
        unsafe {
            (*info).flags.replace_if_exists = 1;
            // A null root means the rename stays in the temporary file's own
            // directory. Both names are single components and the directory
            // chain remains held for the whole operation.
            (*info).root_directory = ptr::null_mut();
            (*info).file_name_length = name_bytes;
            ptr::copy_nonoverlapping(
                name.as_mut_ptr(),
                (*info).file_name.as_mut_ptr(),
                name.len(),
            );
        }
        let buffer_size = u32::try_from(size).map_err(|_| "rename buffer too large".to_owned())?;
        let mut io_status = IoStatusBlock {
            value: IoStatusValue { status: 0 },
            information: 0,
        };
        let status = unsafe {
            NtSetInformationFile(temp.raw(), &mut io_status, info.cast(), buffer_size, 10)
        };
        if status < 0 {
            return Err(format!(
                "native handle-relative addon rename failed: 0x{:08x}",
                status as u32
            ));
        }
        Ok(())
    })();
    if result.is_err() {
        let disposition = FILE_DISPOSITION_INFO { DeleteFile: true };
        let deleted = unsafe {
            SetFileInformationByHandle(
                temp.raw(),
                FileDispositionInfo,
                (&disposition as *const FILE_DISPOSITION_INFO).cast(),
                std::mem::size_of::<FILE_DISPOSITION_INFO>() as u32,
            )
        };
        if deleted == 0 {
            return Err(format!(
                "{}; temporary addon cleanup failed: {}",
                result.unwrap_err(),
                std::io::Error::last_os_error()
            ));
        }
    }
    drop(temp);
    result
}

fn create_file_relative(parent: HANDLE, component: &str) -> Result<Handle, String> {
    use windows_sys::Win32::Storage::FileSystem::FILE_WRITE_DATA;
    if component.is_empty() || component.contains(['\\', '/', '\0']) {
        return Err("single safe path component required".to_owned());
    }
    let mut name: Vec<u16> = component.encode_utf16().collect();
    let byte_len = name
        .len()
        .checked_mul(2)
        .filter(|n| *n <= u16::MAX as usize)
        .ok_or_else(|| "path component is too long".to_owned())? as u16;
    let mut unicode_name = UnicodeString {
        length: byte_len,
        maximum_length: byte_len,
        buffer: name.as_mut_ptr(),
    };
    let mut attributes = ObjectAttributes {
        length: std::mem::size_of::<ObjectAttributes>() as u32,
        root_directory: parent,
        object_name: &mut unicode_name,
        attributes: OBJ_CASE_INSENSITIVE | OBJ_DONT_REPARSE,
        security_descriptor: ptr::null_mut(),
        security_qos: ptr::null_mut(),
    };
    let mut io_status = IoStatusBlock {
        value: IoStatusValue { status: 0 },
        information: 0,
    };
    let mut handle = ptr::null_mut();
    let status = unsafe {
        NtCreateFile(
            &mut handle,
            FILE_WRITE_DATA | FILE_READ_ATTRIBUTES | 0x0001_0000 | 0x0010_0000,
            &mut attributes,
            &mut io_status,
            ptr::null_mut(),
            0,
            FILE_SHARE_READ,
            2,
            FILE_SYNCHRONOUS_IO_NONALERT | FILE_NON_DIRECTORY_FILE,
            ptr::null_mut(),
            0,
        )
    };
    if status < 0 {
        return Err(format!(
            "relative temp create failed: 0x{:08x}",
            status as u32
        ));
    }
    Ok(unsafe { Handle::from_raw(handle) })
}
#[repr(C)]
struct ObjectAttributes {
    length: u32,
    root_directory: HANDLE,
    object_name: *mut UnicodeString,
    attributes: u32,
    security_descriptor: *mut std::ffi::c_void,
    security_qos: *mut std::ffi::c_void,
}
#[repr(C)]
union IoStatusValue {
    status: i32,
    pointer: *mut std::ffi::c_void,
}
#[repr(C)]
struct IoStatusBlock {
    value: IoStatusValue,
    information: usize,
}
#[repr(C)]
union NativeRenameFlags {
    replace_if_exists: u8,
    flags: u32,
}
#[repr(C)]
struct NativeRenameInformation {
    flags: NativeRenameFlags,
    root_directory: HANDLE,
    file_name_length: u32,
    file_name: [u16; 1],
}
#[link(name = "ntdll")]
extern "system" {
    fn NtCreateFile(
        file_handle: *mut HANDLE,
        desired_access: u32,
        object_attributes: *mut ObjectAttributes,
        io_status_block: *mut IoStatusBlock,
        allocation_size: *mut i64,
        file_attributes: u32,
        share_access: u32,
        create_disposition: u32,
        create_options: u32,
        ea_buffer: *mut std::ffi::c_void,
        ea_length: u32,
    ) -> i32;

    fn NtSetInformationFile(
        file_handle: HANDLE,
        io_status_block: *mut IoStatusBlock,
        file_information: *mut std::ffi::c_void,
        length: u32,
        file_information_class: i32,
    ) -> i32;
}

pub struct Handle(HANDLE);

impl Handle {
    pub unsafe fn from_raw(raw: HANDLE) -> Self {
        Self(raw)
    }

    pub fn raw(&self) -> HANDLE {
        self.0
    }
}

impl Drop for Handle {
    fn drop(&mut self) {
        unsafe {
            CloseHandle(self.0);
        }
    }
}

fn query<T: Default>(handle: HANDLE, class: i32) -> Result<T, String> {
    let mut value = T::default();
    let ok = unsafe {
        GetFileInformationByHandleEx(
            handle,
            class,
            &mut value as *mut _ as _,
            std::mem::size_of::<T>() as u32,
        )
    };
    if ok == 0 {
        return Err(format!(
            "GetFileInformationByHandleEx failed: {}",
            std::io::Error::last_os_error()
        ));
    }
    Ok(value)
}

/// Open exactly one name relative to a held directory handle, refusing any
/// reparse point encountered while the kernel parses that component.
pub fn open_relative(parent: HANDLE, component: &str, directory: bool) -> Result<Handle, String> {
    open_relative_with_access(parent, component, directory, 0)
}

/// Open a direct child directory with permission to create one relative file.
pub fn open_directory_for_publish(parent: HANDLE, component: &str) -> Result<Handle, String> {
    open_relative_with_access(
        parent,
        component,
        true,
        FILE_ADD_FILE | FILE_DELETE_CHILD | FILE_TRAVERSE,
    )
}

fn open_relative_with_access(
    parent: HANDLE,
    component: &str,
    directory: bool,
    additional_access: u32,
) -> Result<Handle, String> {
    if component.is_empty()
        || component.contains(['\\', '/', '\0'])
        || component == "."
        || component == ".."
    {
        return Err("single safe path component required".to_owned());
    }
    let mut name: Vec<u16> = component.encode_utf16().collect();
    let byte_len = name
        .len()
        .checked_mul(2)
        .filter(|length| *length <= u16::MAX as usize)
        .ok_or_else(|| "path component is too long".to_owned())? as u16;
    let mut unicode_name = UnicodeString {
        length: byte_len,
        maximum_length: byte_len,
        buffer: name.as_mut_ptr(),
    };
    let mut attributes = ObjectAttributes {
        length: std::mem::size_of::<ObjectAttributes>() as u32,
        root_directory: parent,
        object_name: &mut unicode_name,
        attributes: OBJ_CASE_INSENSITIVE | OBJ_DONT_REPARSE,
        security_descriptor: ptr::null_mut(),
        security_qos: ptr::null_mut(),
    };
    let mut io_status = IoStatusBlock {
        value: IoStatusValue { status: 0 },
        information: 0,
    };
    let desired = FILE_READ_ATTRIBUTES
        | 0x0010_0000 // SYNCHRONIZE
        | if directory {
            FILE_LIST_DIRECTORY
        } else {
            FILE_READ_DATA
        }
        | additional_access;
    let share = if directory {
        FILE_SHARE_READ | FILE_SHARE_WRITE
    } else {
        FILE_SHARE_READ
    };
    let options = FILE_SYNCHRONOUS_IO_NONALERT
        | if directory {
            FILE_DIRECTORY_FILE
        } else {
            FILE_NON_DIRECTORY_FILE
        };
    let mut handle = ptr::null_mut();
    let status = unsafe {
        NtCreateFile(
            &mut handle,
            desired,
            &mut attributes,
            &mut io_status,
            ptr::null_mut(),
            0,
            share,
            FILE_OPEN,
            options,
            ptr::null_mut(),
            0,
        )
    };
    if status < 0 {
        return Err(format!(
            "relative no-reparse open failed: 0x{:08x}",
            status as u32
        ));
    }
    let handle = Handle(handle);
    let tag: FILE_ATTRIBUTE_TAG_INFO = query(handle.raw(), FileAttributeTagInfo)?;
    if tag.FileAttributes & FILE_ATTRIBUTE_REPARSE_POINT != 0 {
        return Err("reparse point denied".to_owned());
    }
    let standard: FILE_STANDARD_INFO = query(handle.raw(), FileStandardInfo)?;
    if directory != standard.Directory {
        return Err("workspace entry type changed".to_owned());
    }
    if unsafe { GetFileType(handle.raw()) } != FILE_TYPE_DISK {
        return Err("only disk files and directories are allowed".to_owned());
    }
    if !directory && standard.NumberOfLinks != 1 {
        return Err("hardlinked files denied".to_owned());
    }
    Ok(handle)
}
