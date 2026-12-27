import ActivityKit
import Foundation
@available(iOS 16.2, *)
struct StrideSession: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        var start: Date
        var elapsed: Int
        var running: Bool
    }
    var title: String
}
