import Foundation
import SQLite3

// One atomic document per logical store, including separate local GPS traces.
final class Store {
    private var db: OpaquePointer?
    private let transient = unsafeBitCast(-1, to: sqlite3_destructor_type.self)
    init() throws {
        let fm = FileManager.default
        let path = try fm.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
            .appendingPathComponent("Stride.sqlite")
        guard sqlite3_open(path.path, &db) == SQLITE_OK,
              sqlite3_exec(db,"CREATE TABLE IF NOT EXISTS records (name TEXT PRIMARY KEY, value TEXT NOT NULL)",nil,nil,nil) == SQLITE_OK
        else { throw CocoaError(.fileWriteUnknown) }
        try fm.setAttributes([.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication], ofItemAtPath: path.path)
    }
    deinit { sqlite3_close(db) }
    func read() throws -> [String:String] {
        var stmt: OpaquePointer?
        defer { sqlite3_finalize(stmt) }
        guard sqlite3_prepare_v2(db,"SELECT name,value FROM records",-1,&stmt,nil) == SQLITE_OK else { throw CocoaError(.fileReadUnknown) }
        var result = [String:String]()
        var rc = sqlite3_step(stmt)
        while rc == SQLITE_ROW {
            result[String(cString: sqlite3_column_text(stmt,0))] = String(cString: sqlite3_column_text(stmt,1))
            rc = sqlite3_step(stmt)
        }
        guard rc == SQLITE_DONE else { throw CocoaError(.fileReadUnknown) }
        return result
    }
    func put(_ key: String, _ value: String?) throws {
        guard key.hasPrefix("stride-") else { throw CocoaError(.fileWriteInvalidFileName) }
        var stmt: OpaquePointer?
        defer { sqlite3_finalize(stmt) }
        let sql = value == nil ? "DELETE FROM records WHERE name=?" : "INSERT OR REPLACE INTO records VALUES (?,?)"
        guard sqlite3_prepare_v2(db,sql,-1,&stmt,nil) == SQLITE_OK,
              sqlite3_bind_text(stmt,1,key,-1,transient) == SQLITE_OK else { throw CocoaError(.fileWriteUnknown) }
        if let v = value { sqlite3_bind_text(stmt,2,v,-1,transient) }
        guard sqlite3_step(stmt) == SQLITE_DONE else { throw CocoaError(.fileWriteUnknown) }
    }
}
