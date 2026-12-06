import { useEffect } from 'react'
import {
  localTaskEndpointEnvironmentId,
  localTaskEndpointForHost
} from '@/local-tasks/local-task-endpoints'
import { retainLocalTaskLibraryEndpoint } from '@/local-tasks/local-task-library-viewers'
import { useLocalTasksDomain } from '@/local-tasks/local-tasks-domain-store'
import {
  isLocalTaskLibraryAutoRecommendOn,
  selectLocalTaskRecommendationPartition
} from '@/local-tasks/session-recommendation/local-task-recommendation-selectors'

/**
 * Keeps a paired library streamed while a session header on its host is on screen. Such a library
 * that reported no project gets no change stream, so a project made elsewhere would leave the
 * header blind to its recommendations; with the switch off and no row, nothing is opened.
 */
export function useFollowSessionLibrary(hostId: string): void {
  const endpoint = localTaskEndpointForHost(hostId)
  const follows = useLocalTasksDomain((state) => {
    const partition = selectLocalTaskRecommendationPartition(state, hostId)
    return (
      partition !== null &&
      (isLocalTaskLibraryAutoRecommendOn(partition) || partition.recommendations.length > 0)
    )
  })
  useEffect(() => {
    if (!follows || !endpoint || localTaskEndpointEnvironmentId(endpoint) === null) {
      return
    }
    return retainLocalTaskLibraryEndpoint(endpoint)
  }, [follows, endpoint])
}
