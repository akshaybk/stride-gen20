import Foundation
import Security

// Save only the existing passphrase-encrypted envelope, never the plaintext PAT.
enum VaultKeychain {
    static let name="stride-vault-access-v1"
    static var query:[String:Any] {
        [kSecClass as String:kSecClassGenericPassword,
         kSecAttrService as String:"io.github.akshaybk.stride.vault",
         kSecAttrAccount as String:ProcessInfo.processInfo.arguments.contains("--smoke-test") ? "stride-self-test" : name]
    }
    static func read()->String? {
        var q=query
        q[kSecReturnData as String]=true
        var result:CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary,&result)==errSecSuccess,let data=result as? Data else{return nil}
        return String(data:data,encoding:.utf8)
    }
    static func put(_ encrypted:String?) -> Bool {
        guard let encrypted else{
            let code=SecItemDelete(query as CFDictionary)
            return code==errSecSuccess || code==errSecItemNotFound || code==errSecMissingEntitlement
        }
        let data=Data(encrypted.utf8)
        let changes:[String:Any]=[kSecValueData as String:data,kSecAttrAccessible as String:kSecAttrAccessibleWhenUnlockedThisDeviceOnly]
        var code=SecItemUpdate(query as CFDictionary,changes as CFDictionary)
        if code==errSecItemNotFound {
            let item=query.merging(changes){_,new in new}
            code=SecItemAdd(item as CFDictionary,nil)
        }
        return code==errSecSuccess && read()==encrypted
    }
}
