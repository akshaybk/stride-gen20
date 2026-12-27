import ActivityKit
import Foundation
@available(iOS 16.2, *)
@MainActor enum SessionDisplay {
    static var pending: Task<Void,Never>?
    static func change(_ action:String, elapsed:Int, title:String) {
        let previous=pending
        let start=Date().addingTimeInterval(-Double(elapsed))
        pending=Task {
            await previous?.value
            let state=StrideSession.ContentState(start:start,elapsed:elapsed,running:action=="start")
            let content=ActivityContent(state:state,staleDate:Date().addingTimeInterval(12*3600))
            for item in Activity<StrideSession>.activities {
                if action=="end" || item.attributes.title != title {
                    await item.end(nil,dismissalPolicy:.immediate)
                }else{
                    await item.update(content)
                    return
                }
            }
            if action=="start" && ActivityAuthorizationInfo().areActivitiesEnabled {
                _ = try? Activity.request(attributes:StrideSession(title:title),content:content,pushType:nil)
            }
        }
    }
}
