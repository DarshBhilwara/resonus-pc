// Desktop entry: runs the boot code (fetch through Rust) first, then the real
// expo-router entry. metro-desktop.js aliases 'expo-router/entry' to this file.
import './boot';
import 'expo-router/entry-classic';
